import express from 'express';
import { randomBytes } from 'node:crypto';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { assertDatabaseConfigured, pool, withTransaction } from './db.js';
import { addYears, isISODate } from './dates.js';
import { bootstrapAdmin, registerAuthRoutes } from './auth.js';
import { initializeSchema } from './init-db.js';
import { findActiveDriveWork, findDriveDocumentsExpiring, registerGoogleDriveRoutes, sendGmailMessage } from './google-drive.js';

export const app = express();
if (process.env.NODE_ENV === 'production') app.set('trust proxy', 1);
app.use(express.json({ limit: '1mb' }));
const frontendDir = resolve(dirname(fileURLToPath(import.meta.url)), '../../public');
app.use(express.static(frontendDir));

const asyncRoute = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
const bad = (message) => Object.assign(new Error(message), { status: 400 });
const requireRole = (...roles) => (req, res, next) => {
  if (!roles.includes(req.user?.role)) return res.status(403).json({ error: 'Seu nível de acesso não permite essa ação.' });
  next();
};
const audit = (client, actor, type, id, action, details = {}) => client.query(
  'INSERT INTO audit_log(entity_type,entity_id,action,details,actor_user_id,actor_name) VALUES($1,$2,$3,$4,$5,$6)',
  [type, id, action, details, actor.id, actor.full_name]);
const normalizeInspectionStages = (input) => {
  if (input === undefined) throw bad('Selecione pelo menos uma etapa em andamento.');
  if (!Array.isArray(input) || input.length > 20) throw bad('Selecione até 20 etapas da obra.');
  const stages = [...new Set(input.map((stage) => String(stage || '').trim()).filter(Boolean))];
  if (!stages.length) throw bad('Selecione pelo menos uma etapa em andamento.');
  if (stages.some((stage) => stage.length > 100 || /[\r\n]/.test(stage))) throw bad('Cada etapa deve ter até 100 caracteres em uma única linha.');
  return stages;
};

let vercelInitialization;
if (process.env.VERCEL) {
  app.use('/api', asyncRoute(async (_req, _res, next) => {
    if (!vercelInitialization) {
      vercelInitialization = (async () => {
        assertDatabaseConfigured();
        await initializeSchema();
        await bootstrapAdmin();
      })().catch((error) => { vercelInitialization = null; throw error; });
    }
    await vercelInitialization;
    next();
  }));
}

app.get('/api/health', asyncRoute(async (_req, res) => {
  await pool.query('SELECT 1');
  res.json({ status: 'ok', database: 'connected' });
}));

registerAuthRoutes(app, asyncRoute, bad);
registerGoogleDriveRoutes(app, asyncRoute);

app.get('/api/contractors', asyncRoute(async (req, res) => {
  const result = await pool.query(`SELECT c.*, count(e.id)::int AS employee_count
    FROM contractors c LEFT JOIN employees e ON e.contractor_id=c.id
    WHERE ($1::text IS NULL OR c.status=$1) GROUP BY c.id ORDER BY c.name`, [req.query.status || null]);
  res.json(result.rows);
}));

app.post('/api/contractors', requireRole('admin', 'manager'), asyncRoute(async (req, res) => {
  const { name, cnpj = null } = req.body;
  if (!name?.trim()) throw bad('Informe o nome da empreiteira.');
  const result = await withTransaction(async (client) => {
    const { rows: [row] } = await client.query('INSERT INTO contractors(name,cnpj,created_by_user_id,created_by_name) VALUES($1,$2,$3,$4) RETURNING *', [name.trim(), cnpj, req.user.id, req.user.full_name]);
    await audit(client, req.user, 'contractor', row.id, 'created'); return row;
  });
  res.status(201).json(result);
}));

app.delete('/api/contractors/:id', requireRole('admin'), asyncRoute(async (req, res) => {
  const result = await withTransaction(async (client) => {
    const { rows: [company] } = await client.query('SELECT id,name FROM contractors WHERE id=$1 FOR UPDATE', [req.params.id]);
    if (!company) return null;
    const { rows: employees } = await client.query('SELECT id FROM employees WHERE contractor_id=$1', [company.id]);
    const employeeIds = employees.map(({ id }) => id);
    const { rowCount: documentsDeleted } = await client.query('DELETE FROM documents WHERE employee_id=ANY($1::uuid[])', [employeeIds]);
    await client.query('DELETE FROM employee_contractor_history WHERE contractor_id=$1 OR employee_id=ANY($2::uuid[])', [company.id, employeeIds]);
    await client.query('DELETE FROM employees WHERE contractor_id=$1', [company.id]);
    await client.query('INSERT INTO audit_log(entity_type,entity_id,action,details,actor_user_id,actor_name) VALUES($1,$2,$3,$4,$5,$6)', [
      'contractor', company.id, 'deleted', { employeesDeleted: employeeIds.length, documentsDeleted }, req.user.id, req.user.full_name,
    ]);
    await client.query('DELETE FROM contractors WHERE id=$1', [company.id]);
    return { employeesDeleted: employeeIds.length, documentsDeleted };
  });
  if (!result) return res.status(404).json({ error: 'Empreiteira não encontrada.' });
  res.json(result);
}));

app.patch('/api/contractors/:id/status', requireRole('admin', 'manager'), asyncRoute(async (req, res) => {
  const { status } = req.body;
  if (!['active', 'inactive'].includes(status)) throw bad('Status deve ser active ou inactive.');
  const result = await withTransaction(async (client) => {
    const { rows: [company] } = await client.query('UPDATE contractors SET status=$1,updated_at=now() WHERE id=$2 RETURNING *', [status, req.params.id]);
    if (!company) return null;
    if (status === 'inactive') {
      await client.query("UPDATE employees SET status='inactive',updated_at=now() WHERE contractor_id=$1 AND status='active'", [company.id]);
      await client.query('UPDATE employee_contractor_history SET ended_on=CURRENT_DATE WHERE contractor_id=$1 AND ended_on IS NULL', [company.id]);
    }
    await audit(client, req.user, 'contractor', company.id, 'status_changed', { status }); return company;
  });
  if (!result) return res.sendStatus(404);
  res.json(result);
}));

app.patch('/api/contractors/:id/ignored', requireRole('admin', 'manager'), asyncRoute(async (req, res) => {
  if (typeof req.body?.ignored !== 'boolean') throw bad('Informe se a empreiteira deve ser ignorada.');
  const result = await withTransaction(async (client) => {
    const { rows: [company] } = await client.query(
      'UPDATE contractors SET ignored=$1,updated_at=now() WHERE id=$2 RETURNING *', [req.body.ignored, req.params.id],
    );
    if (!company) return null;
    await audit(client, req.user, 'contractor', company.id, 'ignore_changed', { ignored: company.ignored });
    return company;
  });
  if (!result) return res.sendStatus(404);
  res.json(result);
}));

app.get('/api/employees', asyncRoute(async (req, res) => {
  const { rows } = await pool.query(`SELECT e.*, c.name AS contractor_name,
      count(d.id)::int AS document_count,
      count(d.id) FILTER (WHERE d.expires_on < CURRENT_DATE)::int AS expired_count,
      count(d.id) FILTER (WHERE d.expires_on BETWEEN CURRENT_DATE AND CURRENT_DATE + INTERVAL '2 months')::int AS expiring_count
    FROM employees e LEFT JOIN contractors c ON c.id=e.contractor_id LEFT JOIN documents d ON d.employee_id=e.id
    WHERE ($1::text IS NULL OR e.status=$1) AND ($2::uuid IS NULL OR e.contractor_id=$2)
      AND ($3::text IS NULL OR e.full_name ILIKE '%'||$3||'%' OR c.name ILIKE '%'||$3||'%')
    GROUP BY e.id,c.name ORDER BY e.full_name`, [req.query.status || null, req.query.contractorId || null, req.query.search || null]);
  res.json(rows);
}));

app.get('/api/employees/:id', asyncRoute(async (req, res) => {
  const { rows: [row] } = await pool.query(`SELECT e.*, c.name AS contractor_name,
      count(d.id)::int AS document_count FROM employees e
    LEFT JOIN contractors c ON c.id=e.contractor_id LEFT JOIN documents d ON d.employee_id=e.id
    WHERE e.id=$1 GROUP BY e.id,c.name`, [req.params.id]);
  if (!row) return res.sendStatus(404);
  res.json(row);
}));

app.post('/api/employees', requireRole('admin', 'manager'), asyncRoute(async (req, res) => {
  const { contractorId, fullName, jobTitle = '', birthDate = null } = req.body;
  if (!contractorId || !fullName?.trim()) throw bad('Informe empreiteira e nome completo.');
  if (birthDate && !isISODate(birthDate)) throw bad('Data de nascimento inválida (use AAAA-MM-DD).');
  const row = await withTransaction(async (client) => {
    const { rows: [company] } = await client.query("SELECT id FROM contractors WHERE id=$1 AND status='active'", [contractorId]);
    if (!company) throw bad('Empreiteira não encontrada ou desligada.');
    const { rows: [employee] } = await client.query(`INSERT INTO employees(contractor_id,full_name,job_title,birth_date,created_by_user_id,created_by_name)
      VALUES($1,$2,$3,$4,$5,$6) RETURNING *`, [contractorId, fullName.trim(), jobTitle, birthDate, req.user.id, req.user.full_name]);
    await client.query('INSERT INTO employee_contractor_history(employee_id,contractor_id,created_by_user_id,created_by_name) VALUES($1,$2,$3,$4)', [employee.id, contractorId, req.user.id, req.user.full_name]);
    await audit(client, req.user, 'employee', employee.id, 'created', { contractorId }); return employee;
  });
  res.status(201).json(row);
}));

app.get('/api/inspection-reports', asyncRoute(async (_req, res) => {
  const { rows } = await pool.query(`SELECT r.id,r.title,r.contractor_id AS "contractorId",c.name AS "contractorName",
    r.work_name AS "workName",r.work_folder_id AS "workFolderId",r.sub_work_name AS "subWorkName",r.sub_work_folder_id AS "subWorkFolderId",r.location,r.inspected_on AS "inspectedOn",to_char(r.start_time,'HH24:MI') AS "startTime",r.description,r.observations,
    r.responsible_name AS "responsibleName",r.stages,r.created_at AS "createdAt"
    FROM inspection_reports r LEFT JOIN contractors c ON c.id=r.contractor_id
    ORDER BY r.inspected_on DESC,r.start_time DESC,r.created_at DESC LIMIT 500`);
  res.set('Cache-Control', 'no-store');
  res.json(rows);
}));

app.post('/api/inspection-reports', asyncRoute(async (req, res) => {
  const title = String(req.body?.title || '').trim();
  const workFolderId = String(req.body?.workFolderId || '').trim();
  const requestedSubWorkIndex = req.body?.subWorkIndex ? Number(req.body.subWorkIndex) : null;
  const responsibleName = String(req.body?.responsibleName || '').trim();
  const location = String(req.body?.location || '').trim();
  const inspectedOn = String(req.body?.inspectedOn || '');
  const startTime = String(req.body?.startTime || '');
  const description = String(req.body?.description || '').trim();
  const observations = String(req.body?.observations || '').trim();
  const stages = normalizeInspectionStages(req.body?.stages);
  if (!title || title.length > 160) throw bad('Informe um título de até 160 caracteres.');
  if (!responsibleName || responsibleName.length > 160) throw bad('Informe o técnico responsável (até 160 caracteres).');
  if (!workFolderId || workFolderId.length > 300 || /[\r\n]/.test(workFolderId)) throw bad('Selecione uma obra ligada no Drive.');
  if (location.length > 200) throw bad('A descrição do local deve ter até 200 caracteres.');
  const parsedInspectionDate = new Date(`${inspectedOn}T12:00:00Z`);
  if (!isISODate(inspectedOn) || Number.isNaN(parsedInspectionDate.getTime()) || parsedInspectionDate.toISOString().slice(0, 10) !== inspectedOn) {
    throw bad('Informe uma data de inspeção válida.');
  }
  if (!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(startTime)) throw bad('Informe um horário de início válido.');
  if (!description || description.length > 10000) throw bad('Descreva a inspeção (até 10.000 caracteres).');
  if (observations.length > 10000) throw bad('As observações devem ter até 10.000 caracteres.');
  const selectedWork = await findActiveDriveWork(workFolderId);
  if (!selectedWork) throw bad('A obra selecionada não está entre as obras ligadas do Drive. Atualize a lista e tente novamente.');
  const { rows: [workConfiguration] } = await pool.query(
    'SELECT work_count AS "workCount",work_folders AS "workFolders" FROM google_drive_work_folders WHERE work_folder_id=$1', [workFolderId],
  );
  const workCount = Math.max(1, Number(workConfiguration?.workCount) || 1);
  const subWorkIndex = workCount === 1 ? 1 : requestedSubWorkIndex;
  if (!Number.isInteger(subWorkIndex) || subWorkIndex < 1 || subWorkIndex > workCount) throw bad('Selecione qual obra dentro da pasta será inspecionada.');
  const selectedSubWork = (workConfiguration?.workFolders || []).find((item) => Number(item.index) === subWorkIndex);
  if (!selectedSubWork?.folderId) throw bad(`A pasta da Obra ${subWorkIndex} ainda não foi configurada. Peça a um administrador ou gestor para configurar essa obra.`);
  const subWorkName = String(selectedSubWork.folderName || `Obra ${subWorkIndex}`);
  const subWorkFolderId = String(selectedSubWork.folderId);
  const workName = selectedWork.name;
  const row = await withTransaction(async (client) => {
    const { rows: [report] } = await client.query(`INSERT INTO inspection_reports
      (title,work_name,work_folder_id,sub_work_name,sub_work_folder_id,location,inspected_on,start_time,description,observations,responsible_name,stages,created_by_user_id)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8::time,$9,$10,$11,$12,$13)
      RETURNING id,title,work_name AS "workName",work_folder_id AS "workFolderId",sub_work_name AS "subWorkName",sub_work_folder_id AS "subWorkFolderId",location,inspected_on AS "inspectedOn",
        to_char(start_time,'HH24:MI') AS "startTime",description,observations,responsible_name AS "responsibleName",stages,created_at AS "createdAt"`,
    [title, workName, workFolderId, subWorkName, subWorkFolderId, location, inspectedOn, startTime, description, observations, responsibleName, stages, req.user.id]);
    await audit(client, req.user, 'inspection_report', report.id, 'created', { title, workName, workFolderId, subWorkName, subWorkFolderId, location, inspectedOn, startTime, responsibleName, stages });
    return report;
  });
  res.status(201).json(row);
}));

app.patch('/api/inspection-reports/:id', asyncRoute(async (req, res) => {
  const title = String(req.body?.title || '').trim();
  const workFolderId = String(req.body?.workFolderId || '').trim();
  const requestedSubWorkIndex = req.body?.subWorkIndex ? Number(req.body.subWorkIndex) : null;
  const responsibleName = String(req.body?.responsibleName || '').trim();
  const location = String(req.body?.location || '').trim();
  const inspectedOn = String(req.body?.inspectedOn || '');
  const startTime = String(req.body?.startTime || '');
  const description = String(req.body?.description || '').trim();
  const observations = String(req.body?.observations || '').trim();
  const stages = normalizeInspectionStages(req.body?.stages);
  if (!title || title.length > 160) throw bad('Informe um título de até 160 caracteres.');
  if (!responsibleName || responsibleName.length > 160) throw bad('Informe o técnico responsável (até 160 caracteres).');
  if (!workFolderId || workFolderId.length > 300 || /[\r\n]/.test(workFolderId)) throw bad('Selecione uma obra ligada no Drive.');
  if (location.length > 200) throw bad('A descrição do local deve ter até 200 caracteres.');
  const parsedInspectionDate = new Date(`${inspectedOn}T12:00:00Z`);
  if (!isISODate(inspectedOn) || Number.isNaN(parsedInspectionDate.getTime()) || parsedInspectionDate.toISOString().slice(0, 10) !== inspectedOn) throw bad('Informe uma data de inspeção válida.');
  if (!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(startTime)) throw bad('Informe um horário de início válido.');
  if (!description || description.length > 10000) throw bad('Descreva a inspeção (até 10.000 caracteres).');
  if (observations.length > 10000) throw bad('As observações devem ter até 10.000 caracteres.');
  const selectedWork = await findActiveDriveWork(workFolderId);
  if (!selectedWork) throw bad('A obra selecionada não está entre as obras ligadas do Drive. Atualize a lista e tente novamente.');
  const { rows: [workConfiguration] } = await pool.query(
    'SELECT work_count AS "workCount",work_folders AS "workFolders" FROM google_drive_work_folders WHERE work_folder_id=$1', [workFolderId],
  );
  const workCount = Math.max(1, Number(workConfiguration?.workCount) || 1);
  const subWorkIndex = workCount === 1 ? 1 : requestedSubWorkIndex;
  if (!Number.isInteger(subWorkIndex) || subWorkIndex < 1 || subWorkIndex > workCount) throw bad('Selecione qual obra dentro da pasta será inspecionada.');
  const selectedSubWork = (workConfiguration?.workFolders || []).find((item) => Number(item.index) === subWorkIndex);
  if (!selectedSubWork?.folderId) throw bad(`A pasta da Obra ${subWorkIndex} ainda não foi configurada. Peça a um administrador ou gestor para configurar essa obra.`);
  const subWorkName = String(selectedSubWork.folderName || `Obra ${subWorkIndex}`);
  const subWorkFolderId = String(selectedSubWork.folderId);
  const result = await withTransaction(async (client) => {
    const { rows: [report] } = await client.query(`UPDATE inspection_reports SET
      title=$2,work_name=$3,work_folder_id=$4,sub_work_name=$5,sub_work_folder_id=$6,location=$7,inspected_on=$8,start_time=$9::time,
      description=$10,observations=$11,responsible_name=$12,stages=$13,updated_at=now()
      WHERE id=$1
      RETURNING id,title,work_name AS "workName",work_folder_id AS "workFolderId",sub_work_name AS "subWorkName",sub_work_folder_id AS "subWorkFolderId",location,inspected_on AS "inspectedOn",
        to_char(start_time,'HH24:MI') AS "startTime",description,observations,responsible_name AS "responsibleName",stages,created_at AS "createdAt"`,
    [req.params.id, title, selectedWork.name, workFolderId, subWorkName, subWorkFolderId, location, inspectedOn, startTime, description, observations, responsibleName, stages]);
    if (!report) return null;
    await audit(client, req.user, 'inspection_report', report.id, 'updated', { title, workName: selectedWork.name, workFolderId, subWorkName, subWorkFolderId, location, inspectedOn, startTime, responsibleName, stages });
    return report;
  });
  if (!result) return res.status(404).json({ error: 'Relatório de inspeção não encontrado.' });
  res.json(result);
}));

app.delete('/api/inspection-reports/:id', asyncRoute(async (req, res) => {
  const result = await withTransaction(async (client) => {
    const { rows: [report] } = await client.query('SELECT id,title FROM inspection_reports WHERE id=$1 FOR UPDATE', [req.params.id]);
    if (!report) return null;
    await audit(client, req.user, 'inspection_report', report.id, 'deleted', { title: report.title });
    await client.query('DELETE FROM inspection_reports WHERE id=$1', [report.id]);
    return { id: report.id };
  });
  if (!result) return res.status(404).json({ error: 'Relatório de inspeção não encontrado.' });
  res.json(result);
}));

app.delete('/api/employees/:id', requireRole('admin'), asyncRoute(async (req, res) => {
  const result = await withTransaction(async (client) => {
    const { rows: [employee] } = await client.query('SELECT id,full_name FROM employees WHERE id=$1 FOR UPDATE', [req.params.id]);
    if (!employee) return null;
    const { rowCount: documentsDeleted } = await client.query('DELETE FROM documents WHERE employee_id=$1', [employee.id]);
    await client.query('DELETE FROM employee_contractor_history WHERE employee_id=$1', [employee.id]);
    await client.query('INSERT INTO audit_log(entity_type,entity_id,action,details,actor_user_id,actor_name) VALUES($1,$2,$3,$4,$5,$6)', [
      'employee', employee.id, 'deleted', { documentsDeleted }, req.user.id, req.user.full_name,
    ]);
    await client.query('DELETE FROM employees WHERE id=$1', [employee.id]);
    return { documentsDeleted };
  });
  if (!result) return res.status(404).json({ error: 'Colaborador não encontrado.' });
  res.json(result);
}));

app.patch('/api/employees/:id/status', requireRole('admin', 'manager'), asyncRoute(async (req, res) => {
  const { status } = req.body;
  if (!['active', 'inactive'].includes(status)) throw bad('Status deve ser active ou inactive.');
  const result = await withTransaction(async (client) => {
    const { rows: [current] } = await client.query('SELECT * FROM employees WHERE id=$1 FOR UPDATE', [req.params.id]);
    if (!current) return null;
    if (status === 'active' && current.status !== 'active') {
      const { rows: [company] } = await client.query("SELECT id FROM contractors WHERE id=$1 AND status='active'", [current.contractor_id]);
      if (!company) throw bad('Reative a empreiteira antes de reativar o colaborador.');
      await client.query('INSERT INTO employee_contractor_history(employee_id,contractor_id) VALUES($1,$2)', [current.id, current.contractor_id]);
    }
    if (status === 'inactive' && current.status === 'active') {
      await client.query('UPDATE employee_contractor_history SET ended_on=CURRENT_DATE WHERE employee_id=$1 AND ended_on IS NULL', [current.id]);
    }
    const { rows: [row] } = await client.query('UPDATE employees SET status=$1,updated_at=now() WHERE id=$2 RETURNING *', [status, req.params.id]);
    await audit(client, req.user, 'employee', row.id, 'status_changed', { status }); return row;
  });
  if (!result) return res.sendStatus(404);
  res.json(result);
}));

app.post('/api/employees/:id/transfer', requireRole('admin', 'manager'), asyncRoute(async (req, res) => {
  const { contractorId } = req.body;
  if (!contractorId) throw bad('Informe a empreiteira de destino.');
  const employee = await withTransaction(async (client) => {
    const { rows: [current] } = await client.query('SELECT * FROM employees WHERE id=$1 FOR UPDATE', [req.params.id]);
    if (!current) return null;
    if (current.status !== 'active') throw bad('Só é possível transferir colaborador ativo.');
    const { rows: [target] } = await client.query("SELECT id FROM contractors WHERE id=$1 AND status='active'", [contractorId]);
    if (!target) throw bad('Empreiteira de destino não encontrada ou desligada.');
    if (current.contractor_id === contractorId) throw bad('O colaborador já pertence a essa empreiteira.');
    await client.query('UPDATE employee_contractor_history SET ended_on=CURRENT_DATE WHERE employee_id=$1 AND ended_on IS NULL', [current.id]);
    await client.query('INSERT INTO employee_contractor_history(employee_id,contractor_id,created_by_user_id,created_by_name) VALUES($1,$2,$3,$4)', [current.id, contractorId, req.user.id, req.user.full_name]);
    const { rows: [updated] } = await client.query('UPDATE employees SET contractor_id=$1,updated_at=now() WHERE id=$2 RETURNING *', [contractorId, current.id]);
    await audit(client, req.user, 'employee', current.id, 'transferred', { from: current.contractor_id, to: contractorId }); return updated;
  });
  if (!employee) return res.sendStatus(404);
  res.json(employee);
}));

app.get('/api/employees/:id/history', asyncRoute(async (req, res) => {
  const { rows } = await pool.query(`SELECT h.*, c.name AS contractor_name FROM employee_contractor_history h
    JOIN contractors c ON c.id=h.contractor_id WHERE h.employee_id=$1 ORDER BY h.started_on`, [req.params.id]);
  res.json(rows);
}));

app.get('/api/employees/:id/documents', asyncRoute(async (req, res) => {
  const { rows } = await pool.query('SELECT * FROM documents WHERE employee_id=$1 ORDER BY expires_on', [req.params.id]);
  res.json(rows);
}));

app.post('/api/employees/:id/documents', requireRole('admin', 'manager'), asyncRoute(async (req, res) => {
  const { documentType, issueDate, expiresOn, isTraining = false } = req.body;
  if (!documentType?.trim() || !isISODate(issueDate)) throw bad('Informe tipo de documento e data de emissão válida.');
  if (expiresOn && !isISODate(expiresOn)) throw bad('Data de validade inválida (use AAAA-MM-DD).');
  const manualExpiry = Boolean(expiresOn);
  const expiry = expiresOn || addYears(issueDate, 2);
  if (expiry < issueDate) throw bad('A validade não pode ser anterior à emissão.');
  const row = await withTransaction(async (client) => {
    const { rows: [person] } = await client.query('SELECT id FROM employees WHERE id=$1', [req.params.id]);
    if (!person) return null;
    const { rows: [doc] } = await client.query(`INSERT INTO documents(employee_id,document_type,issue_date,expires_on,manual_expiry,is_training,created_by_user_id,created_by_name)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`, [person.id, documentType.trim(), issueDate, expiry, manualExpiry, Boolean(isTraining), req.user.id, req.user.full_name]);
    await audit(client, req.user, 'document', doc.id, 'created', { employeeId: person.id }); return doc;
  });
  if (!row) return res.sendStatus(404);
  res.status(201).json(row);
}));

app.patch('/api/documents/:id/expiry', requireRole('admin', 'manager'), asyncRoute(async (req, res) => {
  const { expiresOn } = req.body;
  if (!isISODate(expiresOn)) throw bad('Informe uma data válida (AAAA-MM-DD).');
  const result = await withTransaction(async (client) => {
    const { rows: [doc] } = await client.query('UPDATE documents SET expires_on=$1,manual_expiry=true,updated_at=now() WHERE id=$2 AND issue_date <= $1 RETURNING *', [expiresOn, req.params.id]);
    if (doc) await audit(client, req.user, 'document', doc.id, 'expiry_changed', { expiresOn }); return doc;
  });
  if (!result) return res.status(404).json({ error: 'Documento não encontrado.' });
  res.json(result);
}));

app.delete('/api/documents/:id', requireRole('admin'), asyncRoute(async (req, res) => {
  const result = await withTransaction(async (client) => {
    const { rows: [document] } = await client.query('SELECT id,document_type FROM documents WHERE id=$1 FOR UPDATE', [req.params.id]);
    if (!document) return null;
    await client.query('INSERT INTO audit_log(entity_type,entity_id,action,details,actor_user_id,actor_name) VALUES($1,$2,$3,$4,$5,$6)', [
      'document', document.id, 'deleted', { documentType: document.document_type }, req.user.id, req.user.full_name,
    ]);
    await client.query('DELETE FROM documents WHERE id=$1', [document.id]);
    return true;
  });
  if (!result) return res.status(404).json({ error: 'Documento não encontrado.' });
  res.sendStatus(204);
}));

app.get('/api/dashboard', asyncRoute(async (_req, res) => {
  const { rows: [summary] } = await pool.query(`SELECT
    (SELECT count(*)::int FROM contractors WHERE status='active') AS active_contractors,
    (SELECT count(*)::int FROM employees WHERE status='active') AS active_employees,
    (SELECT count(*)::int FROM documents d JOIN employees e ON e.id=d.employee_id JOIN contractors c ON c.id=e.contractor_id
      WHERE e.status='active' AND c.status='active' AND d.expires_on < CURRENT_DATE) AS expired_documents,
    (SELECT count(*)::int FROM documents d JOIN employees e ON e.id=d.employee_id JOIN contractors c ON c.id=e.contractor_id
      WHERE e.status='active' AND c.status='active' AND d.expires_on BETWEEN CURRENT_DATE AND CURRENT_DATE + INTERVAL '2 months') AS expiring_documents`);
  const { rows: trainings } = await pool.query(`SELECT to_char(date_trunc('month',issue_date),'YYYY-MM') AS month,count(*)::int AS count
    FROM documents WHERE is_training AND issue_date >= date_trunc('year',CURRENT_DATE) GROUP BY 1 ORDER BY 1`);
  res.json({ ...summary, training_counts_by_month: trainings });
}));

for (const route of ['/api/notifications/settings', '/api/gmail/settings']) app.get(route, requireRole('admin', 'manager'), asyncRoute(async (_req, res) => {
  const { rows: [settings] } = await pool.query(`SELECT enabled,recipients,subject,intro,days_before AS "daysBefore",frequency,
    to_char(send_time,'HH24:MI') AS "sendTime",disabled_days AS "disabledDays",updated_at AS "updatedAt" FROM email_notification_settings WHERE id=true`);
  res.set('Cache-Control', 'no-store');
  res.json(settings || { enabled: false, recipients: [], subject: 'Documentos próximos do vencimento', intro: 'Olá, equipe. Segue o resumo de documentos que precisam de acompanhamento.', daysBefore: 60, frequency: 'weekly', sendTime: '09:00', disabledDays: [0, 6] });
}));

for (const route of ['/api/notifications/settings', '/api/gmail/settings', '/api/gmail/status']) app.put(route, requireRole('admin', 'manager'), asyncRoute(async (req, res) => {
  const isAdministrator = req.user.role === 'admin';
  let existingSettings = null;
  if (!isAdministrator) {
    const { rows: [settings] } = await pool.query(`SELECT enabled,days_before AS "daysBefore",frequency,to_char(send_time,'HH24:MI') AS "sendTime",
      disabled_days AS "disabledDays",updated_by_user_id AS "updatedByUserId" FROM email_notification_settings WHERE id=true`);
    existingSettings = settings || null;
  }
  const recipients = [...new Set((Array.isArray(req.body?.recipients) ? req.body.recipients : String(req.body?.recipients || '').split(/[;,\s]+/))
    .map((value) => String(value).trim().toLowerCase()).filter(Boolean))];
  if (recipients.length > 25 || recipients.some((email) => email.length > 254 || !/^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/.test(email))) {
    throw bad('Informe até 25 e-mails válidos para receber o resumo.');
  }
  const subject = String(req.body?.subject || '').trim();
  const intro = String(req.body?.intro || '').trim();
  const daysBefore = isAdministrator ? Number(req.body?.daysBefore) : Number(existingSettings?.daysBefore || 60);
  const frequency = isAdministrator ? (req.body?.frequency === 'daily' ? 'daily' : 'weekly') : (existingSettings?.frequency || 'weekly');
  const sendTime = isAdministrator ? String(req.body?.sendTime || '09:00') : (existingSettings?.sendTime || '09:00');
  const rawDisabledDays = isAdministrator ? (Array.isArray(req.body?.disabledDays) ? req.body.disabledDays : [0, 6]) : (existingSettings?.disabledDays || [0, 6]);
  const disabledDays = [...new Set(rawDisabledDays.map(Number))].sort((a, b) => a - b);
  const enabled = isAdministrator ? req.body?.enabled === true : Boolean(existingSettings?.enabled);
  const updatedByUserId = isAdministrator ? req.user.id : (existingSettings?.updatedByUserId || null);
  if (!subject || subject.length > 180 || !intro || intro.length > 2000 || (isAdministrator && ![7, 14, 30, 60, 90].includes(daysBefore))) throw bad('Confira assunto, mensagem e antecedência do aviso.');
  if (isAdministrator && !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(sendTime)) throw bad('Escolha um horário válido entre 00:00 e 23:59.');
  if (isAdministrator && disabledDays.some((day) => !Number.isInteger(day) || day < 0 || day > 6)) throw bad('Selecione dias da semana válidos.');
  if (isAdministrator && enabled && disabledDays.length === 7) throw bad('Libere pelo menos um dia da semana para o envio automático.');
  if (isAdministrator && enabled && (!recipients.length || !process.env.CRON_SECRET)) throw bad('Para ativar os avisos, informe destinatários e configure CRON_SECRET no Vercel.');
  if (isAdministrator && enabled) {
    const { rows: [gmail] } = await pool.query('SELECT user_id FROM google_gmail_user_connections WHERE user_id=$1', [req.user.id]);
    if (!gmail) throw bad('Conecte seu Gmail antes de ativar os avisos automáticos.');
  }
  const { rows: [saved] } = await pool.query(
    `INSERT INTO email_notification_settings(id,enabled,recipients,subject,intro,days_before,frequency,send_time,disabled_days,updated_by_user_id,updated_at)
     VALUES(true,$1,$2,$3,$4,$5,$6,$7::time,$8::smallint[],$9,now()) ON CONFLICT(id) DO UPDATE SET enabled=EXCLUDED.enabled,
     recipients=EXCLUDED.recipients,subject=EXCLUDED.subject,intro=EXCLUDED.intro,days_before=EXCLUDED.days_before,
     frequency=EXCLUDED.frequency,send_time=EXCLUDED.send_time,disabled_days=EXCLUDED.disabled_days,updated_by_user_id=EXCLUDED.updated_by_user_id,updated_at=now()
     RETURNING enabled,recipients,subject,intro,days_before AS "daysBefore",frequency,to_char(send_time,'HH24:MI') AS "sendTime",disabled_days AS "disabledDays",updated_at AS "updatedAt"`,
    [enabled, recipients, subject, intro, daysBefore, frequency, sendTime, disabledDays, updatedByUserId],
  );
  res.json(saved);
}));

const escapeEmailHtml = (value) => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#39;');
const b64Lines = (value) => Buffer.from(value, 'utf8').toString('base64').replace(/.{1,76}/g, '$&\r\n').trim();
function makeEmailRaw(settings, recipients, documents) {
  const boundary = `sst_${randomBytes(16).toString('hex')}`;
  const subject = `=?UTF-8?B?${Buffer.from(settings.subject, 'utf8').toString('base64')}?=`;
  const displayDate = (value) => { const [year, month, day] = String(value).slice(0, 10).split('-'); return `${day}/${month}/${year}`; };
  const lines = documents.map((item) => `- ${item.employee} | ${item.company} | ${item.work || '—'} | ${item.document} | vence em ${displayDate(item.expiresOn)}`);
  const plain = `${settings.intro}\n\nDocumentos com vencimento nos próximos ${settings.daysBefore} dias:\n\n${lines.join('\n') || 'Nenhum documento vence no período selecionado.'}\n\nResumo gerado pelo Gestão SST.`;
  const htmlRows = documents.map((item) => `<tr><td>${escapeEmailHtml(item.employee)}</td><td>${escapeEmailHtml(item.company)}</td><td>${escapeEmailHtml(item.work || '—')}</td><td>${escapeEmailHtml(item.document)}</td><td>${escapeEmailHtml(displayDate(item.expiresOn))}</td></tr>`).join('') || '<tr><td colspan="5">Nenhum documento vence no período selecionado.</td></tr>';
  const html = `<div style="font-family:Arial,sans-serif;color:#26352d"><p>${escapeEmailHtml(settings.intro).replaceAll('\n', '<br>')}</p><p>Documentos com vencimento nos próximos ${settings.daysBefore} dias:</p><table cellpadding="8" cellspacing="0" border="1" style="border-collapse:collapse;border-color:#dce6dd"><thead><tr><th>Colaborador</th><th>Empreiteira</th><th>Obra</th><th>Documento</th><th>Vencimento</th></tr></thead><tbody>${htmlRows}</tbody></table><p>Resumo gerado pelo Gestão SST.</p></div>`;
  const [to, ...bcc] = recipients;
  const headers = [`To: ${to}`, ...(bcc.length ? [`Bcc: ${bcc.join(', ')}`] : []), `Subject: ${subject}`, 'MIME-Version: 1.0', `Content-Type: multipart/alternative; boundary="${boundary}"`].join('\r\n');
  const body = [`--${boundary}`, 'Content-Type: text/plain; charset="UTF-8"', 'Content-Transfer-Encoding: base64', '', b64Lines(plain), `--${boundary}`, 'Content-Type: text/html; charset="UTF-8"', 'Content-Transfer-Encoding: base64', '', b64Lines(html), `--${boundary}--`, ''].join('\r\n');
  return Buffer.from(`${headers}\r\n\r\n${body}`, 'utf8').toString('base64url');
}

function makeGmailTestRaw(recipient) {
  const subject = `=?UTF-8?B?${Buffer.from('Teste do Gestão SST - Gmail conectado', 'utf8').toString('base64')}?=`;
  const message = [
    `To: ${recipient}`,
    `Subject: ${subject}`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset="UTF-8"',
    'Content-Transfer-Encoding: base64',
    '',
    Buffer.from('Este é um e-mail de teste do Gestão SST. A conexão do Gmail está funcionando. Nenhum aviso automático foi ativado por este teste.', 'utf8').toString('base64'),
  ].join('\r\n');
  return Buffer.from(message, 'utf8').toString('base64url');
}

app.post('/api/gmail/status', asyncRoute(async (req, res) => {
  const recipient = String(req.body?.recipient || '').trim().toLowerCase();
  if (recipient.length > 254 || !/^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/.test(recipient)) throw bad('Informe um endereço de e-mail válido para o teste.');
  const { rows: [gmail] } = await pool.query('SELECT user_id FROM google_gmail_user_connections WHERE user_id=$1', [req.user.id]);
  if (!gmail) throw bad('Conecte seu Gmail antes de enviar o teste.');
  await sendGmailMessage(makeGmailTestRaw(recipient), req.user.id);
  res.json({ sent: true, recipient });
}));

app.post('/api/gmail/send', asyncRoute(async (req, res) => {
  const { rows: [settings] } = await pool.query('SELECT enabled,recipients,subject,intro,days_before AS "daysBefore" FROM email_notification_settings WHERE id=true');
  if (!settings) throw bad('Salve as configurações e os destinatários antes de enviar o resumo.');
  if (!settings.recipients?.length) throw bad('Cadastre ao menos um destinatário e salve as configurações antes de enviar.');
  const { rows: [gmail] } = await pool.query('SELECT user_id FROM google_gmail_user_connections WHERE user_id=$1', [req.user.id]);
  if (!gmail) throw bad('Conecte seu Gmail antes de enviar o resumo.');
  let stage = 'consultar documentos do banco';
  try {
    const today = saoPauloToday();
    const upperBound = addDaysIso(today, Number(settings.daysBefore));
    const { rows: internalDocs } = await pool.query(
      `WITH latest AS (
        SELECT DISTINCT ON (e.id,d.document_type) c.name AS company,e.full_name AS employee,d.document_type AS document,
          d.expires_on AS "expiresOn"
        FROM documents d JOIN employees e ON e.id=d.employee_id JOIN contractors c ON c.id=e.contractor_id
        WHERE e.status='active' AND c.status='active' AND c.ignored=false
        ORDER BY e.id,d.document_type,d.issue_date DESC,d.updated_at DESC
       ) SELECT * FROM latest WHERE "expiresOn" BETWEEN $1::date AND $2::date`, [today, upperBound],
    );
    const { rows: [driveConnection] } = await pool.query('SELECT id FROM google_drive_connection WHERE id=true');
    let driveDocs = [];
    if (driveConnection) {
      stage = 'validar os resultados já consultados no Drive';
      const suppliedDriveDocs = req.body?.driveDocuments;
      if (!Array.isArray(suppliedDriveDocs) || suppliedDriveDocs.length > 5000) {
        throw Object.assign(new Error('Conclua a varredura do Drive na tela antes de enviar o resumo.'), { status: 400, expose: true });
      }
      const isValidDriveDocument = (document) => {
        const fields = ['company', 'work', 'employee', 'document'];
        if (!document || fields.some((field) => typeof document[field] !== 'string' || !document[field].trim() || document[field].length > 300)) return false;
        if (typeof document.expiresOn !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(document.expiresOn)) return false;
        const parsed = new Date(`${document.expiresOn}T12:00:00Z`);
        return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === document.expiresOn;
      };
      if (suppliedDriveDocs.some((document) => !isValidDriveDocument(document))) {
        throw Object.assign(new Error('Os resultados da varredura do Drive estão inválidos. Atualize a consulta e tente novamente.'), { status: 400, expose: true });
      }
      driveDocs = suppliedDriveDocs.filter((document) => document.expiresOn >= today && document.expiresOn <= upperBound);
    }
    const documents = [...internalDocs, ...driveDocs].sort((a, b) => a.expiresOn.localeCompare(b.expiresOn));
    stage = 'enviar a mensagem pelo Gmail';
    await sendGmailMessage(makeEmailRaw(settings, settings.recipients, documents), req.user.id);
    res.json({ sent: true, documentCount: documents.length, recipientCount: settings.recipients.length });
  } catch (error) {
    console.error(`Envio manual do resumo: falha ao ${stage}.`, error);
    if (error.expose) throw error;
    throw Object.assign(new Error(`O envio manual falhou ao ${stage}. Consulte os Logs da função na Vercel para ver o detalhe.`), { status: 502, expose: true });
  }
}));

function saoPauloToday() {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date());
  return `${parts.find((part) => part.type === 'year').value}-${parts.find((part) => part.type === 'month').value}-${parts.find((part) => part.type === 'day').value}`;
}

function saoPauloClock() {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date());
  return { hour: Number(parts.find((part) => part.type === 'hour').value), minute: Number(parts.find((part) => part.type === 'minute').value) };
}

function isNotificationTimeDue(sendTime) {
  const [targetHour, targetMinute] = String(sendTime || '09:00').slice(0, 5).split(':').map(Number);
  const current = saoPauloClock();
  // Vercel Schedules can start late. Once the configured time has passed,
  // let any later run today send; the period key below prevents duplicates.
  return current.hour * 60 + current.minute >= targetHour * 60 + targetMinute;
}

const runNotificationCron = asyncRoute(async (req, res) => {
  const cronSecret = process.env.CRON_SECRET;
  if (!cronSecret || req.get('authorization') !== `Bearer ${cronSecret}`) return res.sendStatus(401);
  const { rows: [settings] } = await pool.query(`SELECT enabled,recipients,subject,intro,days_before AS "daysBefore",frequency,
    to_char(send_time,'HH24:MI') AS "sendTime",disabled_days AS "disabledDays",updated_by_user_id AS "updatedByUserId" FROM email_notification_settings WHERE id=true`);
  if (!settings?.enabled) return res.json({ status: 'disabled' });
  if (!isNotificationTimeDue(settings.sendTime)) return res.json({ status: 'waiting-for-configured-time', sendTime: settings.sendTime || '09:00' });
  const today = saoPauloToday();
  const { periodKey, waiting } = notificationPeriodKey(today, settings.frequency, settings.disabledDays || [0, 6]);
  if (waiting) return res.json({ status: waiting });
  const { rows: [claim] } = await pool.query(
    `INSERT INTO email_notification_runs(period_key,status) VALUES($1,'sending') ON CONFLICT(period_key) DO UPDATE
     SET status='sending',error=NULL,started_at=now(),finished_at=NULL
     WHERE email_notification_runs.status='failed' OR (email_notification_runs.status='sending' AND email_notification_runs.started_at<now()-interval '15 minutes')
     RETURNING period_key`, [periodKey],
  );
  if (!claim) return res.json({ status: 'already-processed', period: periodKey });
  try {
    const upperBound = addDaysIso(today, Number(settings.daysBefore));
    const { rows: internalDocs } = await pool.query(
      `WITH latest AS (
        SELECT DISTINCT ON (e.id,d.document_type) c.name AS company,e.full_name AS employee,d.document_type AS document,
          d.expires_on AS "expiresOn"
        FROM documents d JOIN employees e ON e.id=d.employee_id JOIN contractors c ON c.id=e.contractor_id
        WHERE e.status='active' AND c.status='active' AND c.ignored=false
        ORDER BY e.id,d.document_type,d.issue_date DESC,d.updated_at DESC
       ) SELECT * FROM latest WHERE "expiresOn" BETWEEN $1::date AND $2::date`, [today, upperBound],
    );
    let driveDocs = [];
    const { rows: [driveConnection] } = await pool.query('SELECT id FROM google_drive_connection WHERE id=true');
    if (driveConnection) driveDocs = await findDriveDocumentsExpiring(today, upperBound);
    const allDocs = [...internalDocs, ...driveDocs].sort((a, b) => a.expiresOn.localeCompare(b.expiresOn));
    await sendGmailMessage(makeEmailRaw(settings, settings.recipients, allDocs), settings.updatedByUserId);
    await pool.query("UPDATE email_notification_runs SET status='sent',document_count=$2,finished_at=now() WHERE period_key=$1", [periodKey, allDocs.length]);
    res.json({ status: 'sent', documentCount: allDocs.length, recipientCount: settings.recipients.length, period: periodKey });
  } catch (error) {
    await pool.query("UPDATE email_notification_runs SET status='failed',error=$2,finished_at=now() WHERE period_key=$1", [periodKey, String(error.message || error).slice(0, 1000)]);
    throw error;
  }
});

app.get('/api/notifications/cron', runNotificationCron);
app.get('/api/auth/cron', runNotificationCron);

function notificationPeriodKey(today, frequency, disabledDays = [0, 6]) {
  const blockedDays = new Set((disabledDays || []).map(Number));
  const date = new Date(`${today}T12:00:00Z`);
  const dayOfWeek = date.getUTCDay();
  if (blockedDays.has(dayOfWeek)) return { periodKey: null, waiting: 'waiting-for-allowed-day' };
  if (frequency === 'daily') return { periodKey: `daily:${today}`, waiting: null };
  const weekStart = new Date(date);
  weekStart.setUTCDate(weekStart.getUTCDate() - ((dayOfWeek + 6) % 7));
  const weekKey = weekStart.toISOString().slice(0, 10);
  // If the scheduler misses the first eligible weekday, send on the next
  // eligible day of this week instead of silently losing the weekly summary.
  return { periodKey: `weekly:${weekKey}`, waiting: null };
}

function addDaysIso(isoDate, days) {
  const date = new Date(`${isoDate}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

app.get('/api/audit', requireRole('admin', 'manager'), asyncRoute(async (req, res) => {
  const { rows } = await pool.query('SELECT * FROM audit_log WHERE ($1::text IS NULL OR entity_type=$1) AND ($2::uuid IS NULL OR entity_id=$2) ORDER BY created_at DESC LIMIT 200', [req.query.entityType || null, req.query.entityId || null]);
  res.json(rows);
}));

app.use((err, _req, res, _next) => {
  const status = err.status || (err.code === '23503' ? 400 : 500);
  if (status >= 500) console.error(err);
  res.status(status).json({ error: err.expose ? err.message : status >= 500 ? 'Erro interno do servidor.' : err.message });
});

