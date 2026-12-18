import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { pool } from './db.js';

const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.readonly';
const GMAIL_SEND_SCOPE = 'https://www.googleapis.com/auth/gmail.send';
const GMAIL_EMAIL_SCOPE = 'https://www.googleapis.com/auth/userinfo.email';
const GMAIL_OAUTH_SCOPE = `openid ${GMAIL_EMAIL_SCOPE} ${GMAIL_SEND_SCOPE}`;
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const DRIVE_API = 'https://www.googleapis.com/drive/v3';
const DRIVE_FIELDS = 'files(id,name,mimeType,modifiedTime,webViewLink,parents,size),nextPageToken';
const DRIVE_SCAN_FIELDS = 'files(id,name,mimeType),nextPageToken';

function config() {
  const { GOOGLE_CLIENT_ID: clientId, GOOGLE_CLIENT_SECRET: clientSecret, GOOGLE_REDIRECT_URI: redirectUri, GOOGLE_TOKEN_ENCRYPTION_KEY: keyText } = process.env;
  if (!clientId || !clientSecret || !redirectUri || !keyText) {
    throw Object.assign(new Error('A integração de consulta do Google Drive ainda não está configurada.'), { status: 503, expose: true });
  }
  const key = Buffer.from(keyText, 'base64');
  if (key.length !== 32 || key.toString('base64').replace(/=+$/, '') !== keyText.replace(/=+$/, '')) {
    throw Object.assign(new Error('GOOGLE_TOKEN_ENCRYPTION_KEY deve conter 32 bytes codificados em Base64.'), { status: 503, expose: true });
  }
  return { clientId, clientSecret, redirectUri, key };
}

function gmailConfig() {
  const { GOOGLE_CLIENT_ID: clientId, GOOGLE_CLIENT_SECRET: clientSecret, GOOGLE_GMAIL_REDIRECT_URI: redirectUri, GOOGLE_TOKEN_ENCRYPTION_KEY: keyText } = process.env;
  if (!clientId || !clientSecret || !redirectUri || !keyText) {
    throw Object.assign(new Error('Configure GOOGLE_GMAIL_REDIRECT_URI para conectar o Gmail.'), { status: 503, expose: true });
  }
  const key = Buffer.from(keyText, 'base64');
  if (key.length !== 32) throw Object.assign(new Error('GOOGLE_TOKEN_ENCRYPTION_KEY deve conter 32 bytes codificados em Base64.'), { status: 503, expose: true });
  return { clientId, clientSecret, redirectUri, key };
}

export async function sendGmailMessage(rawMessage, userId) {
  if (!userId) throw Object.assign(new Error('Não há usuário definido como remetente do Gmail.'), { status: 503, expose: true });
  const { clientId, clientSecret, key } = gmailConfig();
  const { rows: [connection] } = await pool.query('SELECT refresh_token FROM google_gmail_user_connections WHERE user_id=$1', [userId]);
  if (!connection) throw Object.assign(new Error('Conecte o Gmail do usuário remetente antes de enviar.'), { status: 503, expose: true });
  let refreshToken;
  try { refreshToken = decryptToken(connection.refresh_token, key); }
  catch {
    throw Object.assign(new Error('Não foi possível abrir o token da conta Gmail. Confira se GOOGLE_TOKEN_ENCRYPTION_KEY permanece igual à chave usada quando o Gmail foi conectado; se necessário, desconecte e conecte o Gmail novamente.'), { status: 503, expose: true });
  }
  const tokenResponse = await googleRequest(TOKEN_URL, {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: clientId, client_secret: clientSecret, refresh_token: refreshToken, grant_type: 'refresh_token' }),
  });
  const { access_token: accessToken } = await tokenResponse.json();
  await googleRequest('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
    method: 'POST', headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ raw: rawMessage }),
  });
}

const hash = (value) => createHash('sha256').update(value).digest('hex');

function encryptToken(value, key) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const ciphertext = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
  return `${iv.toString('base64url')}.${cipher.getAuthTag().toString('base64url')}.${ciphertext.toString('base64url')}`;
}

function decryptToken(value, key) {
  const [iv, tag, ciphertext] = value.split('.').map((part) => Buffer.from(part, 'base64url'));
  const decipher = createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
}

async function googleRequest(url, options = {}) {
  const response = await fetch(url, options);
  if (!response.ok) {
    const detail = await response.json().catch(() => ({}));
    throw Object.assign(new Error(detail.error?.message || detail.error_description || 'A consulta ao Google Drive falhou.'), { status: response.status === 401 ? 503 : 502, expose: true });
  }
  return response;
}

async function getAccessToken() {
  const { clientId, clientSecret, key } = config();
  const { rows: [connection] } = await pool.query('SELECT refresh_token FROM google_drive_connection WHERE id=true');
  if (!connection) throw Object.assign(new Error('Um administrador precisa conectar uma conta do Google Drive.'), { status: 503, expose: true });
  const response = await googleRequest(TOKEN_URL, {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: clientId, client_secret: clientSecret, refresh_token: decryptToken(connection.refresh_token, key), grant_type: 'refresh_token' }),
  });
  return (await response.json()).access_token;
}

async function listDriveFiles(accessToken, query, pageToken, { scan = false } = {}) {
  const url = new URL(`${DRIVE_API}/files`);
  url.searchParams.set('q', query);
  url.searchParams.set('fields', scan ? DRIVE_SCAN_FIELDS : DRIVE_FIELDS);
  // Fetch the largest supported page to reduce sequential round trips during
  // full directory scans while still following every nextPageToken.
  url.searchParams.set('pageSize', '1000');
  // Scan aggregation does not depend on ordering; keep sorting for UI listings.
  if (!scan) url.searchParams.set('orderBy', 'folder,name');
  if (pageToken) url.searchParams.set('pageToken', pageToken);
  const response = await googleRequest(url, { headers: { Authorization: `Bearer ${accessToken}` } });
  return response.json();
}

async function listAllDriveFiles(accessToken, query, options) {
  const files = [];
  let pageToken;
  do {
    const page = await listDriveFiles(accessToken, query, pageToken, options);
    files.push(...(page.files || []));
    pageToken = page.nextPageToken;
  } while (pageToken);
  return files;
}

const escapeDriveQuery = (value) => String(value).replaceAll('\\', '\\\\').replaceAll("'", "\\'");
const DRIVE_FOLDER_MIME = 'application/vnd.google-apps.folder';
const isExactlyOneNumberedFolder = (name = '') => /^1(?:[.\-_\s)º°]|$)/.test(String(name));

async function findDriveFolder(accessToken, name, parentId = null) {
  const query = parentId
    ? `'${escapeDriveQuery(parentId)}' in parents and trashed = false`
    : 'sharedWithMe = true and trashed = false';
  const nameKey = name.trim().toLocaleLowerCase('pt-BR');
  const matches = (await listAllDriveFiles(accessToken, query)).filter((file) =>
    file.mimeType === DRIVE_FOLDER_MIME && file.name?.trim().toLocaleLowerCase('pt-BR') === nameKey);
  if (matches.length > 1) {
    throw Object.assign(new Error(`Há mais de uma pasta chamada “${name}” neste nível do Drive.`), { status: 409, expose: true });
  }
  return matches[0] || null;
}

async function listChildFolders(accessToken, parentId) {
  const files = await listAllDriveFiles(accessToken, `'${escapeDriveQuery(parentId)}' in parents and trashed = false`, { scan: true });
  return files.filter((file) => file.mimeType === DRIVE_FOLDER_MIME);
}

let contractorDirectoryCache = { expiresAt: 0, data: null };
async function getContractorDirectory(accessToken) {
  if (contractorDirectoryCache.data && contractorDirectoryCache.expiresAt > Date.now()) return contractorDirectoryCache.data;
  let parent = null;
  for (const name of ['*ASSESSORIA EDS', '**EMPRESAS DE ASSESSORIA', 'EMPREITEIRA']) {
    parent = await findDriveFolder(accessToken, name, parent?.id || null);
    if (!parent) {
      throw Object.assign(new Error(`Não encontrei a pasta “${name}” no caminho compartilhado do Drive.`), { status: 404, expose: true });
    }
  }
  const entries = await listChildFolders(accessToken, parent.id);
  const archive = entries.find((folder) => folder.name?.trim().toLocaleLowerCase('pt-BR') === '*encerradas - assessoria');
  const active = entries.filter((folder) => folder.id !== archive?.id);
  const archived = archive ? await listChildFolders(accessToken, archive.id) : [];
  const data = { contractorRoot: parent, archive, active, archived };
  contractorDirectoryCache = { data, expiresAt: Date.now() + 30_000 };
  return data;
}

let worksDirectoryCache = { expiresAt: 0, data: null };
async function getWorksDirectory(accessToken) {
  if (worksDirectoryCache.data && worksDirectoryCache.expiresAt > Date.now()) return worksDirectoryCache.data;
  let parent = null;
  for (const name of ['*ASSESSORIA EDS', '**EMPRESAS DE ASSESSORIA']) {
    parent = await findDriveFolder(accessToken, name, parent?.id || null);
    if (!parent) {
      throw Object.assign(new Error(`Não encontrei a pasta “${name}” no caminho compartilhado do Drive.`), { status: 404, expose: true });
    }
  }
  const workRootNames = ['OBRAS - ASSESSORIA', '**OBRAS - ASSESSORIA', '**OBRAS - ASSESSORIA**'];
  let workRoot = null;
  for (const name of workRootNames) {
    workRoot = await findDriveFolder(accessToken, name, parent.id);
    if (workRoot) break;
  }
  if (!workRoot) {
    throw Object.assign(new Error('Não encontrei a pasta “OBRAS - ASSESSORIA” dentro de “**EMPRESAS DE ASSESSORIA”.'), { status: 404, expose: true });
  }
  const workEntries = await listChildFolders(accessToken, workRoot.id);
  let archiveRoot = null;
  for (const name of ['*ENCERRADA - ASSESSORIA', 'ENCERRADA - ASSESSORIA']) {
    archiveRoot = workEntries.find((folder) => folder.name?.trim().toLocaleLowerCase('pt-BR') === name.toLocaleLowerCase('pt-BR'))
      || await findDriveFolder(accessToken, name, parent.id);
    if (archiveRoot) break;
  }
  const folders = workEntries.filter((folder) => folder.id !== archiveRoot?.id);
  const archivedFolders = archiveRoot ? await listChildFolders(accessToken, archiveRoot.id) : [];
  const data = { worksRoot: workRoot, folders, archiveRoot, archivedFolders };
  worksDirectoryCache = { data, expiresAt: Date.now() + 30_000 };
  return data;
}

export async function findActiveDriveWork(folderId) {
  const directory = await getWorksDirectory(await getAccessToken());
  return directory.folders.find((folder) => folder.id === String(folderId)) || null;
}

function driveFileDateDetails(name = '') {
  const match = String(name).match(/(?:^|[^\d])(\d{4})[.\/_\-\s](\d{1,2})[.\/_\-\s](\d{1,2})(?!\d)|(?:^|[^\d])(\d{1,2})[.\/_\-\s](\d{1,2})[.\/_\-\s](\d{2,4})(?!\d)/);
  if (!match) return null;
  let year; let month; let day;
  if (match[1]) [, year, month, day] = match;
  else { [, , , , day, month, year] = match; if (year.length === 2) year = `20${year}`; }
  const issueDate = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  const parsed = new Date(`${issueDate}T12:00:00Z`);
  if (Number.isNaN(parsed.getTime()) || parsed.getUTCFullYear() !== Number(year)
    || parsed.getUTCMonth() + 1 !== Number(month) || parsed.getUTCDate() !== Number(day)) return null;
  const documentType = String(name).replace(match[0], ' ').replace(/\.[^.]+$/, '').replace(/[._\-]+/g, ' ').replace(/\s+/g, ' ').trim().toLocaleLowerCase('pt-BR');
  return { issueDate, documentType: documentType || 'documento sem tipo' };
}

function addTwoYears(isoDate) {
  const [year, month, day] = isoDate.split('-').map(Number);
  const lastDay = new Date(Date.UTC(year + 2, month, 0)).getUTCDate();
  return `${year + 2}-${String(month).padStart(2, '0')}-${String(Math.min(day, lastDay)).padStart(2, '0')}`;
}

const DEFAULT_VALIDITY_RULES = [
  { name: 'Ficha Registro', number: '1', months: 0 }, { name: 'Ordem de Serviço', number: '2', months: 12 },
  { name: 'ASO', number: '3', months: 12 }, { name: 'Ficha de EPI', number: '4', months: 6 },
  { name: 'Termo de Uniforme', number: '5', months: 12 }, { name: 'NR18', number: '8', months: 12 },
  { name: 'Outras', number: 'N/A', months: 24 },
];
async function loadValidityRules(contractorFolderId = '') {
  if (contractorFolderId) {
    const { rows: [contractorRow] } = await pool.query(
      'SELECT rules FROM google_drive_contractor_validity_rules WHERE contractor_folder_id=$1', [contractorFolderId],
    );
    if (contractorRow?.rules) return contractorRow.rules;
  }
  const { rows: [row] } = await pool.query('SELECT rules FROM drive_document_validity_rules WHERE id=true');
  return row?.rules || DEFAULT_VALIDITY_RULES;
}

function addTwoMonths(isoDate) {
  const [year, month, day] = isoDate.split('-').map(Number);
  const target = new Date(Date.UTC(year, month + 1, 1));
  const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  return `${target.getUTCFullYear()}-${String(target.getUTCMonth() + 1).padStart(2, '0')}-${String(Math.min(day, lastDay)).padStart(2, '0')}`;
}

async function summarizeEmployeeFolders(accessToken, employeeRootFolderId, today, rules = DEFAULT_VALIDITY_RULES) {
  const employees = (await listChildFolders(accessToken, employeeRootFolderId)).map((folder) => ({
    id: folder.id, name: folder.name, files: 0, documents: 0, valid: 0, invalid: 0, expired: 0, expiring: 0, noDate: 0, ignoredFolders: 0, registrationFolderFound: false, registrationFiles: 0, complete: true,
  }));
  const summaries = new Map(employees.map((employee) => [employee.id, employee]));
  const documentsByEmployee = new Map(employees.map((employee) => [employee.id, new Map()]));
  const documentFoldersByEmployee = new Map(employees.map((employee) => [employee.id, new Map()]));
  let pending = employees.map((employee) => ({ folderId: employee.id, employeeId: employee.id, depth: 0, registrationFolder: false, documentFolderId: null }));
  let visited = 0;
  while (pending.length) {
    const batch = pending.splice(0, 6);
    const results = await Promise.all(batch.map(async (folder) => ({ folder, entries: await listAllDriveFiles(accessToken, `'${escapeDriveQuery(folder.folderId)}' in parents and trashed = false`, { scan: true }) })));
    for (const { folder, entries } of results) {
      visited += 1;
      const summary = summaries.get(folder.employeeId);
      if (!summary) continue;
      for (const entry of entries) {
        if (entry.mimeType === DRIVE_FOLDER_MIME) {
          if (folder.depth === 0 && !/^\d/.test(String(entry.name || ''))) {
            summary.ignoredFolders += 1;
            continue;
          }
          const prefix = String(entry.name || '').match(/^(\d+)/)?.[1];
          const folderRule = rules.find((rule) => rule.number !== 'N/A' && String(rule.number) === prefix);
          const registrationFolder = folder.depth === 0 && folderRule?.months === 0;
          if (registrationFolder) summary.registrationFolderFound = true;
          const documentFolderId = folder.depth === 0 ? entry.id : folder.documentFolderId;
          if (folder.depth === 0) documentFoldersByEmployee.get(folder.employeeId).set(entry.id, { registrationFolder, files: 0, name: entry.name });
          if (folder.depth >= 19 || visited + pending.length >= 2000) summary.complete = false;
          else pending.push({ folderId: entry.id, employeeId: folder.employeeId, depth: folder.depth + 1, registrationFolder: folder.registrationFolder || registrationFolder, documentFolderId });
          continue;
        }
        summary.files += 1;
        if (folder.documentFolderId) {
          const documentFolder = documentFoldersByEmployee.get(folder.employeeId).get(folder.documentFolderId);
          if (documentFolder) documentFolder.files += 1;
        }
        if (folder.registrationFolder) {
          summary.registrationFiles += 1;
          continue;
        }
        const dateDetails = driveFileDateDetails(entry.name);
        const documentType = dateDetails?.documentType
          || String(entry.name || '').replace(/\.[^.]+$/, '').replace(/[._\-]+/g, ' ').replace(/\s+/g, ' ').trim().toLocaleLowerCase('pt-BR')
          || 'documento sem tipo';
        const docFolder = folder.documentFolderId ? documentFoldersByEmployee.get(folder.employeeId).get(folder.documentFolderId) : null;
        const prefix = String(docFolder?.name || '').match(/^(\d+)/)?.[1];
        const rule = rules.find((item) => item.number !== 'N/A' && String(item.number) === prefix)
          || rules.find((item) => item.name === 'Outras');
        // A numbered Drive folder is the canonical document type. Group all
        // files below it together so older files with slightly different names
        // cannot be counted as separate, expired document types.
        const documentKey = folder.documentFolderId || documentType;
        const candidates = documentsByEmployee.get(folder.employeeId).get(documentKey) || [];
        candidates.push({ name: entry.name, document: docFolder?.name || documentType, issueDate: dateDetails?.issueDate || null, months: Number(rule?.months ?? 24) });
        documentsByEmployee.get(folder.employeeId).set(documentKey, candidates);
      }
    }
  }
  for (const employee of employees) {
    const documents = documentsByEmployee.get(employee.id);
    const documentFolders = [...documentFoldersByEmployee.get(employee.id).values()];
    const emptyRequiredFolders = employee.complete ? documentFolders.filter((folder) => !folder.registrationFolder && !folder.files).length : 0;
    employee.documents = documents.size + (employee.registrationFolderFound ? 1 : 0) + emptyRequiredFolders;
    employee.emptyFolders = emptyRequiredFolders;
    employee.invalid += emptyRequiredFolders;
    if (employee.registrationFolderFound) {
      if (employee.registrationFiles) employee.valid += 1;
      else if (employee.complete) employee.invalid += 1;
    }
    employee.expiringDocuments = [];
    for (const candidates of documents.values()) {
      const dated = candidates.filter((candidate) => candidate.issueDate).sort((a, b) => b.issueDate.localeCompare(a.issueDate));
      const latest = dated[0];
      if (!latest) employee.noDate += 1;
      else {
        const expiresOn = addValidityMonths(latest.issueDate, latest.months);
        if (expiresOn < today) { employee.invalid += 1; employee.expired += 1; }
        else if (expiresOn <= addDaysForSummary(today, 90)) {
          employee.expiringDocuments.push({ document: latest.document, expiresOn });
          if (expiresOn <= addTwoMonths(today)) employee.expiring += 1;
          else employee.valid += 1;
        }
        else employee.valid += 1;
      }
    }
  }
  return employees;
}

function addValidityMonths(isoDate, months) {
  const [year, month, day] = isoDate.split('-').map(Number);
  if (months === 0) return isoDate;
  const target = new Date(Date.UTC(year, month - 1 + months, 1));
  const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  return `${target.getUTCFullYear()}-${String(target.getUTCMonth() + 1).padStart(2, '0')}-${String(Math.min(day, lastDay)).padStart(2, '0')}`;
}

function addDaysForSummary(isoDate, days) {
  const date = new Date(`${isoDate}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export async function findDriveDocumentsExpiring(today, upperBound) {
  const accessToken = await getAccessToken();
  const directory = await getContractorDirectory(accessToken);
  const activeCompanyIds = new Set(directory.active.map((folder) => folder.id));
  const { rows: assignments } = await pool.query(
    `SELECT contractor_folder_id AS "companyFolderId",work_count AS "workCount",work_folders AS "workFolders"
     FROM google_drive_contractor_folders WHERE ignored=false AND contractor_folder_id=ANY($1::text[])`,
    [[...activeCompanyIds]],
  );
  const roots = assignments.flatMap((assignment) => (assignment.workFolders || [])
    .filter((work) => Number(work.index) <= Number(assignment.workCount))
    .flatMap((work) => [['active', work.activeFolderId], ['pj', work.pjFolderId]]
      .filter(([, folderId]) => folderId)
      .map(([employeeStatus, folderId]) => ({
        companyFolderId: assignment.companyFolderId,
        workName: work.folderName || `Obra ${work.index}`,
        employeeRootFolderId: folderId,
        employeeStatus,
      }))));
  const { rows: validityRows } = await pool.query('SELECT contractor_folder_id,rules FROM google_drive_contractor_validity_rules');
  const rulesByCompany = new Map(validityRows.map((row) => [row.contractor_folder_id, row.rules]));
  const companiesById = new Map(directory.active.map((folder) => [folder.id, folder.name]));
  const results = [];
  const failures = [];
  for (let offset = 0; offset < roots.length; offset += 4) {
    const batch = roots.slice(offset, offset + 4);
    await Promise.all(batch.map(async (root) => {
      try {
        const workers = await listChildFolders(accessToken, root.employeeRootFolderId);
        const rules = rulesByCompany.get(root.companyFolderId) || await loadValidityRules(root.companyFolderId);
        for (let workerOffset = 0; workerOffset < workers.length; workerOffset += 4) {
          await Promise.all(workers.slice(workerOffset, workerOffset + 4).map(async (worker) => {
            const topEntries = await listAllDriveFiles(accessToken, `'${escapeDriveQuery(worker.id)}' in parents and trashed=false`, { scan: true });
            const categories = new Map();
            const queue = [];
            for (const entry of topEntries) {
              if (entry.mimeType === DRIVE_FOLDER_MIME) {
                if (!/^\d/.test(String(entry.name || ''))) continue;
                const prefix = String(entry.name).match(/^(\d+)/)?.[1];
                const matchedRule = rules.find((rule) => rule.number !== 'N/A' && String(rule.number) === prefix);
                if (matchedRule?.months === 0) continue;
                categories.set(entry.id, { name: entry.name, months: Number(matchedRule?.months ?? rules.find((rule) => rule.name === 'Outras')?.months ?? 24), files: [] });
                queue.push({ folderId: entry.id, categoryId: entry.id, depth: 0 });
              } else {
                const key = '__root__';
                if (!categories.has(key)) categories.set(key, { name: 'Outras Documentações', months: Number(rules.find((rule) => rule.name === 'Outras')?.months ?? 24), files: [] });
                categories.get(key).files.push(entry.name);
              }
            }
            let visited = 0;
            while (queue.length) {
              const folderBatch = queue.splice(0, 6);
              const entriesByFolder = await Promise.all(folderBatch.map(async (item) => ({ item, entries: await listAllDriveFiles(accessToken, `'${escapeDriveQuery(item.folderId)}' in parents and trashed=false`, { scan: true }) })));
              for (const { item, entries } of entriesByFolder) {
                visited += 1;
                if (visited > 2000) throw new Error('A pasta do colaborador excede o limite de verificação.');
                for (const entry of entries) {
                  if (entry.mimeType === DRIVE_FOLDER_MIME) {
                    if (item.depth < 19) queue.push({ folderId: entry.id, categoryId: item.categoryId, depth: item.depth + 1 });
                  } else categories.get(item.categoryId)?.files.push(entry.name);
                }
              }
            }
            for (const category of categories.values()) {
              const dated = category.files.map((name) => ({ name, details: driveFileDateDetails(name) })).filter((item) => item.details)
                .sort((a, b) => b.details.issueDate.localeCompare(a.details.issueDate));
              if (!dated.length) continue;
              const latest = dated[0];
              const expiresOn = addValidityMonths(latest.details.issueDate, category.months);
              if (expiresOn >= today && expiresOn <= upperBound) results.push({
                company: companiesById.get(root.companyFolderId) || 'Empreiteira', work: root.workName,
                employee: worker.name, document: category.name, expiresOn,
              });
            }
          }));
        }
      } catch (error) { failures.push(`${companiesById.get(root.companyFolderId) || root.companyFolderId} / ${root.workName}: ${error.message}`); }
    }));
  }
  if (failures.length) throw Object.assign(new Error(`Falha ao verificar o Drive; nenhum resumo foi enviado. ${failures.slice(0, 5).join(' | ')}`), { status: 502, expose: true });
  return results;
}

async function summarizeDriveDocumentFolder(accessToken, folderId, today, rules) {
  const selectedFolder = await getDriveFile(accessToken, folderId);
  const prefix = String(selectedFolder.name || '').match(/^(\d+)/)?.[1];
  const matchedRule = rules.find((rule) => rule.number !== 'N/A' && String(rule.number) === prefix);
  if (!matchedRule && !/^\d/.test(String(selectedFolder.name || ''))) {
    return { folderId, files: 0, noDateFiles: 0, complete: true, latestDate: null, expiresOn: null, status: 'ignored', latestFileName: null };
  }
  const registrationFolder = matchedRule?.months === 0;
  const pending = [{ folderId, depth: 0 }];
  const visited = new Set();
  let latest = null;
  let files = 0;
  let noDateFiles = 0;
  let complete = true;
  while (pending.length) {
    const batch = pending.splice(0, 6);
    const results = await Promise.all(batch.map(async (folder) => ({
      folder,
      entries: await listAllDriveFiles(accessToken, `'${escapeDriveQuery(folder.folderId)}' in parents and trashed = false`, { scan: true }),
    })));
    for (const { folder, entries } of results) {
      if (visited.has(folder.folderId)) continue;
      visited.add(folder.folderId);
      for (const entry of entries) {
        if (entry.mimeType === DRIVE_FOLDER_MIME) {
          if (folder.depth >= 19 || visited.size + pending.length >= 2000) complete = false;
          else pending.push({ folderId: entry.id, depth: folder.depth + 1 });
          continue;
        }
        files += 1;
        const dateDetails = driveFileDateDetails(entry.name);
        if (!dateDetails) { noDateFiles += 1; continue; }
        if (!latest || dateDetails.issueDate > latest.issueDate) latest = { ...dateDetails, name: entry.name };
      }
    }
  }
  return {
    folderId, files, noDateFiles, complete, rule: registrationFolder ? 'presence' : 'latest-date',
    latestDate: latest?.issueDate || null,
    expiresOn: latest ? addValidityMonths(latest.issueDate, matchedRule?.months ?? rules.find((rule) => rule.name === 'Outras')?.months ?? 24) : null,
    status: registrationFolder ? (files ? 'valid' : 'expired') : latest
      ? (addValidityMonths(latest.issueDate, matchedRule?.months ?? rules.find((rule) => rule.name === 'Outras')?.months ?? 24) < today ? 'expired' : 'valid')
      : (files ? 'no-date' : 'empty'),
    latestFileName: latest?.name || null,
  };
}

async function getDriveFile(accessToken, fileId) {
  const response = await googleRequest(`${DRIVE_API}/files/${encodeURIComponent(fileId)}?fields=${encodeURIComponent('id,name,mimeType,parents')}&supportsAllDrives=true`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  return response.json();
}

async function assertDriveDescendant(accessToken, folderId, contractorFolderId) {
  if (!folderId || folderId.length > 300 || /[\r\n]/.test(folderId)) {
    throw Object.assign(new Error('Selecione uma pasta válida do Drive.'), { status: 400, expose: true });
  }
  let current = await getDriveFile(accessToken, folderId);
  if (current.mimeType !== DRIVE_FOLDER_MIME) {
    throw Object.assign(new Error('O item selecionado não é uma pasta.'), { status: 400, expose: true });
  }
  if (current.id === contractorFolderId) return current;
  for (let depth = 0; depth < 20; depth += 1) {
    if ((current.parents || []).includes(contractorFolderId)) return current;
    if (!current.parents?.length) break;
    current = await getDriveFile(accessToken, current.parents[0]);
  }
  throw Object.assign(new Error('A pasta escolhida não pertence ao diretório autorizado.'), { status: 400, expose: true });
}

async function assertFolderReadableForUser(user, accessToken, folderId, allowedRootId) {
  if (user?.role === 'admin') return;
  if (!allowedRootId || allowedRootId.length > 300 || /[\r\n]/.test(allowedRootId)) {
    throw Object.assign(new Error('O administrador ainda não liberou esta pasta para consulta.'), { status: 403, expose: true });
  }
  const { rows } = await pool.query('SELECT work_count,work_folders FROM google_drive_contractor_folders');
  const isAllowed = rows.some((row) => (row.work_folders || []).some((work) => Number(work.index) <= Number(row.work_count)
    && [work.activeFolderId, work.inactiveFolderId, work.pjFolderId].includes(allowedRootId)));
  if (!isAllowed) throw Object.assign(new Error('Esta pasta não foi liberada pelo administrador.'), { status: 403, expose: true });
  await assertDriveDescendant(accessToken, folderId, allowedRootId);
}

export function registerGoogleDriveRoutes(app, asyncRoute) {
  app.get('/api/gmail/status', asyncRoute(async (req, res) => {
    const { rows: [connection] } = await pool.query('SELECT connected_at,account_email FROM google_gmail_user_connections WHERE user_id=$1', [req.user.id]);
    const status = { configured: Boolean(process.env.GOOGLE_GMAIL_REDIRECT_URI), connected: Boolean(connection), connectedAt: connection?.connected_at || null };
    status.accountEmail = connection?.account_email || null;
    if (req.user?.role === 'admin' || req.user?.role === 'manager') {
      const { rows: [settings] } = await pool.query(`SELECT enabled,recipients,subject,intro,days_before AS "daysBefore",frequency,
        to_char(send_time,'HH24:MI') AS "sendTime",disabled_days AS "disabledDays",updated_at AS "updatedAt" FROM email_notification_settings WHERE id=true`);
      status.notifications = settings || { enabled: false, recipients: [], subject: 'Documentos próximos do vencimento', intro: 'Olá, equipe. Segue o resumo de documentos que precisam de acompanhamento.', daysBefore: 60, frequency: 'weekly', sendTime: '09:00', disabledDays: [0, 6] };
    }
    res.set('Cache-Control', 'no-store');
    res.json(status);
  }));

  app.get('/api/gmail/connect', asyncRoute(async (req, res) => {
    const { clientId, redirectUri } = gmailConfig();
    const state = randomBytes(32).toString('base64url');
    await pool.query('DELETE FROM google_drive_oauth_states WHERE expires_at<=now()');
    await pool.query('INSERT INTO google_drive_oauth_states(state_hash,user_id,scope,expires_at) VALUES($1,$2,$3,now()+interval \'10 minutes\')', [hash(state), req.user.id, GMAIL_OAUTH_SCOPE]);
    const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
    for (const [key, value] of Object.entries({ client_id: clientId, redirect_uri: redirectUri, response_type: 'code', scope: GMAIL_OAUTH_SCOPE, access_type: 'offline', prompt: 'consent', state })) url.searchParams.set(key, value);
    res.json({ url: url.toString() });
  }));

  app.get('/api/gmail/callback', asyncRoute(async (req, res) => {
    if (req.query.error) return res.redirect('/#gmail-error');
    const state = String(req.query.state || '');
    if (!state || !req.query.code) return res.status(400).send('Parâmetros OAuth inválidos.');
    const { rows: [oauthState] } = await pool.query('DELETE FROM google_drive_oauth_states WHERE state_hash=$1 AND expires_at>now() AND scope=$2 RETURNING user_id', [hash(state), GMAIL_OAUTH_SCOPE]);
    if (!oauthState) return res.status(403).send('Solicitação OAuth expirada ou inválida.');
    const { rows: [user] } = await pool.query('SELECT id,role,active FROM app_users WHERE id=$1', [oauthState.user_id]);
    if (!user?.active) return res.status(403).send('É necessário um usuário ativo para conectar o Gmail.');
    const { clientId, clientSecret, redirectUri, key } = gmailConfig();
    let tokenResponse;
    try {
      tokenResponse = await googleRequest(TOKEN_URL, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ code: String(req.query.code), client_id: clientId, client_secret: clientSecret, redirect_uri: redirectUri, grant_type: 'authorization_code' }) });
    } catch { return res.redirect('/#gmail-error'); }
    const tokens = await tokenResponse.json();
    const grantedScopes = String(tokens.scope || '').split(/\s+/);
    if (![GMAIL_SEND_SCOPE, GMAIL_EMAIL_SCOPE, 'openid'].every((scope) => grantedScopes.includes(scope))) return res.redirect('/#gmail-error');
    let accountEmail;
    try {
      const profileResponse = await googleRequest('https://openidconnect.googleapis.com/v1/userinfo', {
        headers: { Authorization: `Bearer ${tokens.access_token}` },
      });
      const profile = await profileResponse.json();
      accountEmail = String(profile.email || '').trim().toLowerCase();
      if (!accountEmail || profile.email_verified !== true) return res.redirect('/#gmail-error');
    } catch (error) {
      console.error('Não foi possível identificar a conta Gmail conectada.', error);
      return res.redirect('/#gmail-error');
    }
    let refreshToken = tokens.refresh_token;
    if (!refreshToken) {
      const { rows: [existing] } = await pool.query('SELECT refresh_token FROM google_gmail_user_connections WHERE user_id=$1', [user.id]);
      if (!existing) return res.redirect('/#gmail-error');
      refreshToken = decryptToken(existing.refresh_token, key);
    }
    await pool.query(`INSERT INTO google_gmail_user_connections(user_id,refresh_token,account_email) VALUES($1,$2,$3)
      ON CONFLICT(user_id) DO UPDATE SET refresh_token=EXCLUDED.refresh_token,account_email=EXCLUDED.account_email,connected_at=now()`, [user.id, encryptToken(refreshToken, key), accountEmail]);
    res.redirect('/#gmail-connected');
  }));

  app.delete('/api/gmail/connection', asyncRoute(async (req, res) => {
    await pool.query('DELETE FROM google_gmail_user_connections WHERE user_id=$1', [req.user.id]);
    res.sendStatus(204);
  }));

  app.get('/api/drive/validity-rules', asyncRoute(async (req, res) => {
    const contractorFolderId = String(req.query.companyFolderId || '');
    if (contractorFolderId && (contractorFolderId.length > 300 || /[\r\n]/.test(contractorFolderId))) {
      throw Object.assign(new Error('Empreiteira inválida para consultar as validades.'), { status: 400, expose: true });
    }
    res.set('Cache-Control', 'no-store');
    res.json({ rules: await loadValidityRules(contractorFolderId) });
  }));

  app.put('/api/drive/validity-rules', asyncRoute(async (req, res) => {
    if (!['admin', 'manager'].includes(req.user?.role)) return res.status(403).json({ error: 'Somente administradores e gestores podem configurar validades.' });
    const contractorFolderId = String(req.body?.companyFolderId || '');
    if (!contractorFolderId || contractorFolderId.length > 300 || /[\r\n]/.test(contractorFolderId)) {
      throw Object.assign(new Error('Empreiteira inválida para configurar as validades.'), { status: 400, expose: true });
    }
    if (req.user?.role === 'manager') {
      const directory = await getContractorDirectory(await getAccessToken());
      if (![...directory.active, ...directory.archived].some((folder) => folder.id === contractorFolderId)) {
        throw Object.assign(new Error('Empreiteira inválida para configuração.'), { status: 403, expose: true });
      }
    }
    const rules = req.body?.rules;
    const validMonths = [0, 1, 3, 6, 12, 18, 24];
    if (!Array.isArray(rules) || rules.length !== DEFAULT_VALIDITY_RULES.length
      || rules.some((rule, index) => !rule || String(rule.name) !== DEFAULT_VALIDITY_RULES[index].name
        || !(rule.number === 'N/A' || /^\d{1,3}$/.test(String(rule.number))) || !validMonths.includes(Number(rule.months)))) {
      throw Object.assign(new Error('Configuração de validade inválida.'), { status: 400, expose: true });
    }
    const normalized = rules.map((rule) => ({ name: String(rule.name), number: String(rule.number).toUpperCase(), months: Number(rule.months) }));
    const { rows: [saved] } = await pool.query(
      `INSERT INTO google_drive_contractor_validity_rules(contractor_folder_id,rules,updated_at)
       VALUES($1,$2::jsonb,now()) ON CONFLICT(contractor_folder_id) DO UPDATE SET
       rules=EXCLUDED.rules,updated_at=now() RETURNING rules`, [contractorFolderId, JSON.stringify(normalized)],
    );
    res.json({ rules: saved.rules });
  }));

  app.post('/api/drive/validity-rules', asyncRoute(async (req, res) => {
    if (!['admin', 'manager'].includes(req.user?.role)) return res.status(403).json({ error: 'Somente administradores e gestores podem restaurar as validades.' });
    const contractorFolderId = String(req.body?.companyFolderId || '');
    if (!contractorFolderId || contractorFolderId.length > 300 || /[\r\n]/.test(contractorFolderId)) {
      throw Object.assign(new Error('Empreiteira inválida para restaurar as validades.'), { status: 400, expose: true });
    }
    if (req.user?.role === 'manager') {
      const directory = await getContractorDirectory(await getAccessToken());
      if (![...directory.active, ...directory.archived].some((folder) => folder.id === contractorFolderId)) {
        throw Object.assign(new Error('Empreiteira inválida para configuração.'), { status: 403, expose: true });
      }
    }
    const { rows: [saved] } = await pool.query(
      `INSERT INTO google_drive_contractor_validity_rules(contractor_folder_id,rules,updated_at)
       VALUES($1,$2::jsonb,now()) ON CONFLICT(contractor_folder_id) DO UPDATE SET
       rules=EXCLUDED.rules,updated_at=now() RETURNING rules`, [contractorFolderId, JSON.stringify(DEFAULT_VALIDITY_RULES)],
    );
    res.json({ rules: saved.rules });
  }));

  // OAuth callback is intentionally handled before the app's session middleware:
  // Google returns here without our application cookie. A one-use state binds it
  // to the administrator who initiated the connection.
  app.get('/api/drive/callback', asyncRoute(async (req, res) => {
    if (req.query.error) return res.redirect('/#drive-error');
    const state = String(req.query.state || '');
    if (!state || !req.query.code) return res.status(400).send('Parâmetros OAuth inválidos.');
    const { rows: [oauthState] } = await pool.query(
      'DELETE FROM google_drive_oauth_states WHERE state_hash=$1 AND expires_at>now() AND scope=$2 RETURNING user_id', [hash(state), DRIVE_SCOPE],
    );
    if (!oauthState) return res.status(403).send('Solicitação OAuth expirada ou inválida.');
    const { rows: [user] } = await pool.query('SELECT id,role,active FROM app_users WHERE id=$1', [oauthState.user_id]);
    if (!user?.active || user.role !== 'admin') return res.status(403).send('É necessário um administrador ativo para conectar o Drive.');
    const { clientId, clientSecret, redirectUri, key } = config();
    let tokenResponse;
    try {
      tokenResponse = await googleRequest(TOKEN_URL, {
        method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ code: String(req.query.code), client_id: clientId, client_secret: clientSecret, redirect_uri: redirectUri, grant_type: 'authorization_code' }),
      });
    } catch { return res.redirect('/#drive-error'); }
    const tokens = await tokenResponse.json();
    const grantedScopes = String(tokens.scope || '').split(/\s+/);
    if (!grantedScopes.includes(DRIVE_SCOPE)) return res.redirect('/#drive-error');
    let refreshToken = tokens.refresh_token;
    if (!refreshToken) {
      const { rows: [existing] } = await pool.query('SELECT refresh_token FROM google_drive_connection WHERE id=true');
      if (!existing) return res.redirect('/#drive-error');
      refreshToken = decryptToken(existing.refresh_token, key);
    }
    refreshToken = encryptToken(refreshToken, key);
    await pool.query(`INSERT INTO google_drive_connection(id,refresh_token,account_email,connected_by_user_id)
      VALUES(true,$1,NULL,$2) ON CONFLICT(id) DO UPDATE SET refresh_token=EXCLUDED.refresh_token,
      account_email=NULL,connected_by_user_id=EXCLUDED.connected_by_user_id,connected_at=now()`, [refreshToken, user.id]);
    await pool.query(`INSERT INTO audit_log(entity_type,entity_id,action,details,actor_user_id,actor_name)
      SELECT 'integration',$1,'google_drive_readonly_connected','{}'::jsonb,$1,full_name FROM app_users WHERE id=$1`, [user.id]);
    res.redirect('/#drive-connected');
  }));

  app.get('/api/drive/status', asyncRoute(async (_req, res) => {
    const { rows: [connection] } = await pool.query('SELECT connected_at FROM google_drive_connection WHERE id=true');
    const configured = Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET && process.env.GOOGLE_REDIRECT_URI && process.env.GOOGLE_TOKEN_ENCRYPTION_KEY);
    res.json({ configured, connected: Boolean(connection), connectedAt: connection?.connected_at || null });
  }));

  app.get('/api/drive/connect', asyncRoute(async (req, res) => {
    if (req.user.role !== 'admin') return res.status(403).json({ error: 'Somente Administradores podem conectar o Google Drive.' });
    const { clientId, redirectUri } = config();
    const state = randomBytes(32).toString('base64url');
    await pool.query('DELETE FROM google_drive_oauth_states WHERE expires_at<=now()');
    await pool.query('INSERT INTO google_drive_oauth_states(state_hash,user_id,scope,expires_at) VALUES($1,$2,$3,now()+interval \'10 minutes\')', [hash(state), req.user.id, DRIVE_SCOPE]);
    const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
    for (const [key, value] of Object.entries({
      client_id: clientId, redirect_uri: redirectUri, response_type: 'code', scope: DRIVE_SCOPE,
      access_type: 'offline', prompt: 'consent', include_granted_scopes: 'true', state,
    })) url.searchParams.set(key, value);
    res.json({ url: url.toString() });
  }));

  app.delete('/api/drive/connection', asyncRoute(async (req, res) => {
    if (req.user.role !== 'admin') return res.status(403).json({ error: 'Somente Administradores podem desconectar o Google Drive.' });
    const { rows: [connection] } = await pool.query('SELECT refresh_token FROM google_drive_connection WHERE id=true');
    await pool.query('DELETE FROM google_drive_connection WHERE id=true');
    if (connection) {
      try {
        const { key } = config();
        await fetch('https://oauth2.googleapis.com/revoke', {
          method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({ token: decryptToken(connection.refresh_token, key) }),
        });
      } catch { /* The local connection is removed even if revocation is unavailable. */ }
    }
    res.sendStatus(204);
  }));

  app.get('/api/drive/files', asyncRoute(async (req, res) => {
    const accessToken = await getAccessToken();
    const folderId = String(req.query.folderId || 'root');
    if (folderId.length > 300 || /[\r\n]/.test(folderId)) throw Object.assign(new Error('Pasta inválida.'), { status: 400, expose: true });
    const sharedWithMe = req.query.sharedWithMe === 'true' && folderId === 'root';
    const configCompanyId = String(req.query.configCompanyId || '');
    if (req.user?.role === 'manager' && configCompanyId) {
      const directory = await getContractorDirectory(accessToken);
      const knownCompany = [...directory.active, ...directory.archived].some((folder) => folder.id === configCompanyId);
      if (!knownCompany) throw Object.assign(new Error('Empreiteira inválida para configuração.'), { status: 403, expose: true });
      await assertDriveDescendant(accessToken, folderId, configCompanyId);
    } else if (req.user?.role !== 'admin') {
      if (sharedWithMe || folderId === 'root') {
        throw Object.assign(new Error('A navegação geral do Drive está disponível somente para administradores.'), { status: 403, expose: true });
      } else if (req.query.workRootId) {
        const workRootId = String(req.query.workRootId);
        const directory = await getWorksDirectory(accessToken);
        const knownWork = [...directory.folders, ...directory.archivedFolders].some((folder) => folder.id === workRootId);
        if (!knownWork) throw Object.assign(new Error('Obra inválida para consulta.'), { status: 403, expose: true });
        await assertDriveDescendant(accessToken, folderId, workRootId);
      } else await assertFolderReadableForUser(req.user, accessToken, folderId, String(req.query.allowedRootId || ''));
    }
    const q = sharedWithMe
      ? 'sharedWithMe = true and trashed = false'
      : `'${escapeDriveQuery(folderId)}' in parents and trashed=false`;
    const result = await listDriveFiles(accessToken, q, req.query.pageToken ? String(req.query.pageToken) : undefined);
    res.set('Cache-Control', 'no-store');
    res.json(result);
  }));

  app.get('/api/drive/employee-folder-statuses', asyncRoute(async (req, res) => {
    const accessToken = await getAccessToken();
    const folderId = String(req.query.folderId || '');
    const allowedRootId = String(req.query.allowedRootId || '');
    const today = String(req.query.today || '');
    if (!folderId || folderId.length > 300 || /[\r\n]/.test(folderId)) throw Object.assign(new Error('Pasta de funcionários inválida.'), { status: 400, expose: true });
    if (!/^\d{4}-\d{2}-\d{2}$/.test(today) || Number.isNaN(new Date(`${today}T12:00:00Z`).getTime())) {
      throw Object.assign(new Error('Data de referência inválida.'), { status: 400, expose: true });
    }
    await assertFolderReadableForUser(req.user, accessToken, folderId, allowedRootId);
    const contractorFolderId = String(req.query.companyFolderId || '');
    const employees = await summarizeEmployeeFolders(accessToken, folderId, today, await loadValidityRules(contractorFolderId));
    res.set('Cache-Control', 'no-store');
    res.json({ employees });
  }));

  app.get('/api/drive/folder-validity', asyncRoute(async (req, res) => {
    const accessToken = await getAccessToken();
    const folderIds = [...new Set(String(req.query.folderIds || '').split(',').filter(Boolean))];
    const allowedRootId = String(req.query.allowedRootId || '');
    const today = String(req.query.today || '');
    if (!folderIds.length || folderIds.length > 100 || folderIds.some((id) => id.length > 300 || /[\r\n]/.test(id))) {
      throw Object.assign(new Error('Selecione de 1 a 100 pastas válidas para verificar.'), { status: 400, expose: true });
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(today) || Number.isNaN(new Date(`${today}T12:00:00Z`).getTime())) {
      throw Object.assign(new Error('Data de referência inválida.'), { status: 400, expose: true });
    }
    const summaries = [];
    const validityRules = await loadValidityRules(String(req.query.companyFolderId || ''));
    for (let offset = 0; offset < folderIds.length; offset += 6) {
      const batch = folderIds.slice(offset, offset + 6);
      summaries.push(...await Promise.all(batch.map(async (folderId) => {
        await assertFolderReadableForUser(req.user, accessToken, folderId, allowedRootId);
        return summarizeDriveDocumentFolder(accessToken, folderId, today, validityRules);
      })));
    }
    res.set('Cache-Control', 'no-store');
    res.json({ folders: summaries });
  }));

  app.get('/api/drive/contractor-validity', asyncRoute(async (req, res) => {
    const accessToken = await getAccessToken();
    const contractorFolderId = String(req.query.companyFolderId || '');
    const today = String(req.query.today || '');
    if (!contractorFolderId || contractorFolderId.length > 300 || /[\r\n]/.test(contractorFolderId)) {
      throw Object.assign(new Error('Empreiteira do Drive inválida.'), { status: 400, expose: true });
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(today) || Number.isNaN(new Date(`${today}T12:00:00Z`).getTime())) {
      throw Object.assign(new Error('Data de referência inválida.'), { status: 400, expose: true });
    }
    const { rows: [assignment] } = await pool.query(
      'SELECT work_count,work_folders FROM google_drive_contractor_folders WHERE contractor_folder_id=$1', [contractorFolderId],
    );
    const workCount = Number(assignment?.work_count) || 1;
    const workFolders = assignment?.work_folders || [];
    const expectedRoots = workCount + workFolders.filter((work) => Number(work.index) <= workCount && work.pjFolderId).length;
    const roots = [];
    for (let index = 1; index <= workCount; index += 1) {
      const work = workFolders.find((item) => Number(item.index) === index);
      for (const [status, folderId] of [['active', work?.activeFolderId], ['pj', work?.pjFolderId]]) {
        if (folderId) roots.push({ folderId, workIndex: index, status });
      }
    }
    const summary = { configuredRoots: roots.length, expectedRoots, employees: 0, files: 0, valid: 0, invalid: 0, noDate: 0, ignoredFolders: 0, failedRoots: 0, complete: true };
    for (const root of roots) {
      try {
        const employees = await summarizeEmployeeFolders(accessToken, root.folderId, today, await loadValidityRules(contractorFolderId));
        for (const employee of employees) {
          summary.employees += 1;
          summary.files += employee.files;
          summary.valid += employee.valid;
          summary.invalid += employee.invalid;
          summary.noDate += employee.noDate;
          summary.ignoredFolders += employee.ignoredFolders;
          if (!employee.complete) summary.complete = false;
        }
      } catch {
        summary.failedRoots += 1;
        summary.complete = false;
      }
    }
    res.set('Cache-Control', 'no-store');
    res.json(summary);
  }));

  app.get('/api/drive/contractors', asyncRoute(async (_req, res) => {
    const accessToken = await getAccessToken();
    const { contractorRoot, archive, active, archived } = await getContractorDirectory(accessToken);
    const { rows: ignoredRows } = await pool.query('SELECT contractor_folder_id FROM google_drive_contractor_folders WHERE ignored=true');

    res.set('Cache-Control', 'no-store');
    res.json({ contractorRoot, archive, active, archived, ignoredFolderIds: ignoredRows.map((row) => row.contractor_folder_id) });
  }));

  app.get('/api/drive/works', asyncRoute(async (_req, res) => {
    const accessToken = await getAccessToken();
    const { worksRoot, folders, archiveRoot, archivedFolders } = await getWorksDirectory(accessToken);
    const { rows: workConfigs } = await pool.query('SELECT work_folder_id,ignored,work_count,work_folders FROM google_drive_work_folders');
    const configByWork = new Map(workConfigs.map((row) => [row.work_folder_id, row]));
    const withDriveLinks = (items) => items.map((folder) => ({
      ...folder,
      ignored: Boolean(configByWork.get(folder.id)?.ignored),
      workCount: Number(configByWork.get(folder.id)?.work_count) || 1,
      workFolders: configByWork.get(folder.id)?.work_folders || [],
      webViewLink: folder.webViewLink || `https://drive.google.com/drive/folders/${encodeURIComponent(folder.id)}`,
    }));
    res.set('Cache-Control', 'no-store');
    res.json({ worksRoot, folders: withDriveLinks(folders), archiveRoot, archivedFolders: withDriveLinks(archivedFolders), ignoredFolderIds: workConfigs.filter((row) => row.ignored).map((row) => row.work_folder_id) });
  }));

  app.put('/api/drive/work-folders', asyncRoute(async (req, res) => {
    if (!['admin', 'manager'].includes(req.user?.role)) {
      return res.status(403).json({ error: 'Somente administradores e gestores podem configurar obras.' });
    }
    const workFolderId = String(req.body?.workFolderId || '');
    if (!workFolderId || workFolderId.length > 300 || /[\r\n]/.test(workFolderId)) {
      throw Object.assign(new Error('Obra do Drive inválida.'), { status: 400, expose: true });
    }
    const type = req.body?.type || 'ignore';
    if (type === 'ignore' && typeof req.body?.ignored !== 'boolean') throw Object.assign(new Error('Informe se a obra deve ser ignorada.'), { status: 400, expose: true });
    const workCount = Number(req.body?.workCount);
    if (type === 'work-count' && (!Number.isInteger(workCount) || workCount < 1 || workCount > 4)) {
      throw Object.assign(new Error('A quantidade de obras deve ser de 1 a 4.'), { status: 400, expose: true });
    }
    if (type === 'work-folder' || type === 'report-folder') {
      const workIndex = Number(req.body?.workIndex);
      if (!Number.isInteger(workIndex) || workIndex < 1 || workIndex > 4) throw Object.assign(new Error('Selecione uma obra entre 1 e 4.'), { status: 400, expose: true });
    }
    if (!['ignore', 'work-count', 'work-folder', 'report-folder'].includes(type)) throw Object.assign(new Error('Configuração de obra inválida.'), { status: 400, expose: true });
    const directory = await getWorksDirectory(await getAccessToken());
    const knownWork = [...directory.folders, ...directory.archivedFolders].some((folder) => folder.id === workFolderId);
    if (!knownWork) throw Object.assign(new Error('Obra inválida para configuração.'), { status: 403, expose: true });
    let work;
    if (type === 'ignore') {
      ({ rows: [work] } = await pool.query(
        `INSERT INTO google_drive_work_folders(work_folder_id,ignored,updated_by_user_id,updated_at)
         VALUES($1,$2,$3,now()) ON CONFLICT(work_folder_id) DO UPDATE SET
         ignored=EXCLUDED.ignored,updated_by_user_id=EXCLUDED.updated_by_user_id,updated_at=now()
         RETURNING work_folder_id AS "workFolderId",ignored,work_count AS "workCount",work_folders AS "workFolders"`,
        [workFolderId, req.body.ignored, req.user.id],
      ));
    } else if (type === 'work-count') {
      ({ rows: [work] } = await pool.query(
        `INSERT INTO google_drive_work_folders(work_folder_id,work_count,updated_by_user_id,updated_at)
         VALUES($1,$2,$3,now()) ON CONFLICT(work_folder_id) DO UPDATE SET
         work_count=EXCLUDED.work_count,updated_by_user_id=EXCLUDED.updated_by_user_id,updated_at=now()
         RETURNING work_folder_id AS "workFolderId",ignored,work_count AS "workCount",work_folders AS "workFolders"`,
        [workFolderId, workCount, req.user.id],
      ));
    } else if (type === 'work-folder') {
      const workIndex = Number(req.body.workIndex);
      const folderId = String(req.body.folderId || '');
      const { rows: [current] } = await pool.query(
        'SELECT work_count,work_folders FROM google_drive_work_folders WHERE work_folder_id=$1', [workFolderId],
      );
      const currentCount = Number(current?.work_count) || 1;
      if (workIndex > currentCount) throw Object.assign(new Error('Aumente a quantidade de obras antes de configurar esta pasta.'), { status: 400, expose: true });
      if (req.body.folderId && (folderId.length > 300 || /[\r\n]/.test(folderId))) throw Object.assign(new Error('Pasta da obra inválida.'), { status: 400, expose: true });
      const folder = folderId ? await assertDriveDescendant(await getAccessToken(), folderId, workFolderId) : null;
      const existing = current?.work_folders || [];
      const existingWork = existing.find((item) => Number(item.index) === workIndex);
      const workFolders = existing.filter((item) => Number(item.index) !== workIndex);
      if (folder) workFolders.push({ ...existingWork, index: workIndex, folderId: folder.id, folderName: folder.name });
      workFolders.sort((a, b) => Number(a.index) - Number(b.index));
      ({ rows: [work] } = await pool.query(
        `INSERT INTO google_drive_work_folders(work_folder_id,work_count,work_folders,updated_by_user_id,updated_at)
         VALUES($1,$2,$3::jsonb,$4,now()) ON CONFLICT(work_folder_id) DO UPDATE SET
         work_folders=EXCLUDED.work_folders,updated_by_user_id=EXCLUDED.updated_by_user_id,updated_at=now()
         RETURNING work_folder_id AS "workFolderId",ignored,work_count AS "workCount",work_folders AS "workFolders"`,
        [workFolderId, currentCount, JSON.stringify(workFolders), req.user.id],
      ));
    } else {
      const workIndex = Number(req.body.workIndex);
      const folderId = String(req.body.folderId || '');
      const { rows: [current] } = await pool.query(
        'SELECT work_count,work_folders FROM google_drive_work_folders WHERE work_folder_id=$1', [workFolderId],
      );
      const currentCount = Number(current?.work_count) || 1;
      if (workIndex > currentCount) throw Object.assign(new Error('Aumente a quantidade de obras antes de configurar a pasta de relatórios.'), { status: 400, expose: true });
      const workFolders = current?.work_folders || [];
      const existingWork = workFolders.find((item) => Number(item.index) === workIndex);
      if (!existingWork?.folderId) throw Object.assign(new Error('Selecione primeiro a pasta raiz desta obra.'), { status: 400, expose: true });
      if (req.body.folderId && (folderId.length > 300 || /[\r\n]/.test(folderId))) throw Object.assign(new Error('Pasta de relatórios inválida.'), { status: 400, expose: true });
      const folder = folderId ? await assertDriveDescendant(await getAccessToken(), folderId, existingWork.folderId) : null;
      const updatedWorkFolders = workFolders.map((item) => Number(item.index) === workIndex
        ? { ...item, reportFolderId: folder?.id || null, reportFolderName: folder?.name || null }
        : item);
      ({ rows: [work] } = await pool.query(
        `INSERT INTO google_drive_work_folders(work_folder_id,work_count,work_folders,updated_by_user_id,updated_at)
         VALUES($1,$2,$3::jsonb,$4,now()) ON CONFLICT(work_folder_id) DO UPDATE SET
         work_folders=EXCLUDED.work_folders,updated_by_user_id=EXCLUDED.updated_by_user_id,updated_at=now()
         RETURNING work_folder_id AS "workFolderId",ignored,work_count AS "workCount",work_folders AS "workFolders"`,
        [workFolderId, currentCount, JSON.stringify(updatedWorkFolders), req.user.id],
      ));
    }
    res.json(work);
  }));

  app.get('/api/drive/contractor-folders', asyncRoute(async (req, res) => {
    const contractorFolderId = String(req.query.companyFolderId || '');
    if (!contractorFolderId || contractorFolderId.length > 300 || /[\r\n]/.test(contractorFolderId)) {
      throw Object.assign(new Error('Empreiteira do Drive inválida.'), { status: 400, expose: true });
    }
    const { rows: [assignment] } = await pool.query(
      `SELECT work_count AS "workCount", work_folders AS "workFolders", ignored
       FROM google_drive_contractor_folders WHERE contractor_folder_id=$1`, [contractorFolderId],
    );
    res.set('Cache-Control', 'no-store');
    res.json(assignment || { workCount: 1, workFolders: [], ignored: false });
  }));

  app.get('/api/drive/employee-directory', asyncRoute(async (req, res) => {
    const companyFolderIds = [...new Set(String(req.query.companyFolderIds || '').split(',').filter(Boolean))];
    if (companyFolderIds.length > 100 || companyFolderIds.some((id) => id.length > 300 || /[\r\n]/.test(id))) {
      throw Object.assign(new Error('A lista de empreiteiras é inválida.'), { status: 400, expose: true });
    }
    if (!companyFolderIds.length) return res.json({ assignments: [], employees: [], errors: [] });

    const accessToken = await getAccessToken();
    const { rows } = await pool.query(
      `SELECT contractor_folder_id AS "companyFolderId", work_count AS "workCount", work_folders AS "workFolders", ignored
       FROM google_drive_contractor_folders WHERE contractor_folder_id=ANY($1::text[])`, [companyFolderIds],
    );
    const roots = rows.flatMap((assignment) => (assignment.workFolders || [])
      .filter((work) => Number(work.index) <= Number(assignment.workCount))
      .flatMap((work) => [['active', work.activeFolderId], ['inactive', work.inactiveFolderId], ['pj', work.pjFolderId]]
        .filter(([, folderId]) => folderId)
        .map(([employeeStatus, folderId]) => ({
          companyFolderId: assignment.companyFolderId,
          workIndex: Number(work.index),
          workName: work.folderName || `Obra ${work.index}`,
          employeeRootFolderId: folderId,
          employeeRootName: work[`${employeeStatus}FolderName`],
          employeeStatus,
        }))));
    const employees = [];
    const errors = [];
    for (let offset = 0; offset < roots.length; offset += 4) {
      const batch = roots.slice(offset, offset + 4);
      const results = await Promise.all(batch.map(async (root) => {
        try {
          await assertFolderReadableForUser(req.user, accessToken, root.employeeRootFolderId, root.employeeRootFolderId);
          return { root, folders: await listChildFolders(accessToken, root.employeeRootFolderId) };
        } catch (error) {
          return { root, error: error.message || 'Não foi possível consultar esta pasta.' };
        }
      }));
      for (const result of results) {
        if (result.error) errors.push({ ...result.root, message: result.error });
        else employees.push(...result.folders.map((folder) => ({
          id: folder.id,
          name: folder.name || 'Colaborador sem nome',
          ...result.root,
        })));
      }
    }
    res.set('Cache-Control', 'no-store');
    res.json({ assignments: rows, employees, errors });
  }));

  app.get('/api/drive/employee-directory-validity', asyncRoute(async (req, res) => {
    const companyFolderIds = [...new Set(String(req.query.companyFolderIds || '').split(',').filter(Boolean))];
    if (companyFolderIds.length > 100 || companyFolderIds.some((id) => id.length > 300 || /[\r\n]/.test(id))) {
      throw Object.assign(new Error('A lista de empreiteiras é inválida.'), { status: 400, expose: true });
    }
    if (!companyFolderIds.length) return res.json({ roots: [], errors: [] });
    const today = String(req.query.today || '');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(today) || Number.isNaN(new Date(`${today}T12:00:00Z`).getTime())) {
      throw Object.assign(new Error('Data de referência inválida.'), { status: 400, expose: true });
    }
    const accessToken = await getAccessToken();
    const { rows } = await pool.query(
      `SELECT contractor_folder_id AS "companyFolderId", work_count AS "workCount", work_folders AS "workFolders"
       FROM google_drive_contractor_folders WHERE contractor_folder_id=ANY($1::text[]) AND ignored=false`, [companyFolderIds],
    );
    const roots = rows.flatMap((assignment) => (assignment.workFolders || [])
      .filter((work) => Number(work.index) <= Number(assignment.workCount))
      .flatMap((work) => [['active', work.activeFolderId], ['pj', work.pjFolderId]]
        .filter(([, folderId]) => folderId)
        .map(([employeeStatus, folderId]) => ({
          companyFolderId: assignment.companyFolderId,
          workIndex: Number(work.index),
          employeeRootFolderId: folderId,
          employeeStatus,
        }))));
    const rulesByCompany = new Map(await Promise.all(
      [...new Set(roots.map((root) => root.companyFolderId))]
        .map(async (companyFolderId) => [companyFolderId, await loadValidityRules(companyFolderId)]),
    ));
    const summaries = [];
    const errors = [];
    for (let offset = 0; offset < roots.length; offset += 2) {
      const results = await Promise.all(roots.slice(offset, offset + 2).map(async (root) => {
        try {
          await assertFolderReadableForUser(req.user, accessToken, root.employeeRootFolderId, root.employeeRootFolderId);
          return { root, employees: await summarizeEmployeeFolders(accessToken, root.employeeRootFolderId, today, rulesByCompany.get(root.companyFolderId)) };
        } catch (error) {
          return { root, error: error.message || 'Não foi possível validar esta pasta.' };
        }
      }));
      for (const result of results) {
        if (result.error) errors.push({ ...result.root, message: result.error });
        else summaries.push({ ...result.root, employees: result.employees });
      }
    }
    res.set('Cache-Control', 'no-store');
    res.json({ roots: summaries, errors });
  }));

  app.put('/api/drive/contractor-folders', asyncRoute(async (req, res) => {
    // Configuration actions in this route are shared by administrators and managers.
    if (!['admin', 'manager'].includes(req.user?.role)) {
      return res.status(403).json({ error: 'Somente administradores e gestores podem configurar essas pastas.' });
    }
    const contractorFolderId = String(req.body?.companyFolderId || '');
    if (!contractorFolderId || contractorFolderId.length > 300 || /[\r\n]/.test(contractorFolderId)) {
      throw Object.assign(new Error('Empreiteira do Drive inválida.'), { status: 400, expose: true });
    }
    const { type, folderId } = req.body || {};
    if (req.user?.role === 'manager') {
      const directory = await getContractorDirectory(await getAccessToken());
      const knownCompany = [...directory.active, ...directory.archived].some((folder) => folder.id === contractorFolderId);
      if (!knownCompany) throw Object.assign(new Error('Empreiteira inválida para configuração.'), { status: 403, expose: true });
    }
    if (type === 'ignore') {
      if (typeof req.body.ignored !== 'boolean') throw Object.assign(new Error('Informe se a empreiteira deve ser ignorada.'), { status: 400, expose: true });
      const { rows: [assignment] } = await pool.query(
        `INSERT INTO google_drive_contractor_folders(contractor_folder_id,ignored,updated_by_user_id,updated_at)
         VALUES($1,$2,$3,now()) ON CONFLICT(contractor_folder_id) DO UPDATE SET
         ignored=EXCLUDED.ignored,updated_by_user_id=EXCLUDED.updated_by_user_id,updated_at=now()
         RETURNING work_count AS "workCount",work_folders AS "workFolders",ignored`,
        [contractorFolderId, req.body.ignored, req.user.id],
      );
      res.json(assignment);
      return;
    }
    if (type === 'work-count') {
      const workCount = Number(req.body.workCount);
      if (!Number.isInteger(workCount) || workCount < 1 || workCount > 4) {
        throw Object.assign(new Error('A quantidade de obras deve ser de 1 a 4.'), { status: 400, expose: true });
      }
      const { rows: [current] } = await pool.query('SELECT work_folders FROM google_drive_contractor_folders WHERE contractor_folder_id=$1', [contractorFolderId]);
      const workFolders = current?.work_folders || [];
      const { rows: [assignment] } = await pool.query(
        `INSERT INTO google_drive_contractor_folders(contractor_folder_id,work_count,work_folders,updated_by_user_id,updated_at)
         VALUES($1,$2,$3::jsonb,$4,now()) ON CONFLICT(contractor_folder_id) DO UPDATE SET
         work_count=EXCLUDED.work_count,work_folders=EXCLUDED.work_folders,updated_by_user_id=EXCLUDED.updated_by_user_id,updated_at=now()
         RETURNING work_count AS "workCount",work_folders AS "workFolders"`,
        [contractorFolderId, workCount, JSON.stringify(workFolders), req.user.id],
      );
      res.json(assignment);
      return;
    }
    if (type === 'work') {
      const workIndex = Number(req.body.workIndex);
      if (!Number.isInteger(workIndex) || workIndex < 1 || workIndex > 4) {
        throw Object.assign(new Error('Selecione uma obra entre 1 e 4.'), { status: 400, expose: true });
      }
      const { rows: [current] } = await pool.query('SELECT work_count,work_folders FROM google_drive_contractor_folders WHERE contractor_folder_id=$1', [contractorFolderId]);
      const workCount = current?.work_count || 1;
      if (workIndex > workCount) throw Object.assign(new Error('Aumente a quantidade de obras antes de configurar esta pasta.'), { status: 400, expose: true });
      const folder = folderId ? await assertDriveDescendant(await getAccessToken(), String(folderId), contractorFolderId) : null;
      const existingWork = (current?.work_folders || []).find((work) => Number(work.index) === workIndex) || {};
      const workFolders = (current?.work_folders || []).filter((work) => Number(work.index) !== workIndex);
      workFolders.push({ ...existingWork, index: workIndex, folderId: folder?.id || null, folderName: folder?.name || null });
      workFolders.sort((a, b) => Number(a.index) - Number(b.index));
      const { rows: [assignment] } = await pool.query(
        `INSERT INTO google_drive_contractor_folders(contractor_folder_id,work_count,work_folders,updated_by_user_id,updated_at)
         VALUES($1,$2,$3::jsonb,$4,now()) ON CONFLICT(contractor_folder_id) DO UPDATE SET
         work_folders=EXCLUDED.work_folders,updated_by_user_id=EXCLUDED.updated_by_user_id,updated_at=now()
         RETURNING work_count AS "workCount",work_folders AS "workFolders"`,
        [contractorFolderId, workCount, JSON.stringify(workFolders), req.user.id],
      );
      res.json(assignment);
      return;
    }
    if (type === 'work-employee') {
      const workIndex = Number(req.body.workIndex);
      const employeeStatus = req.body.employeeStatus;
      if (!Number.isInteger(workIndex) || workIndex < 1 || workIndex > 4 || !['active', 'inactive', 'pj'].includes(employeeStatus)) {
        throw Object.assign(new Error('Obra ou situação de funcionários inválida.'), { status: 400, expose: true });
      }
      const { rows: [current] } = await pool.query('SELECT work_count,work_folders FROM google_drive_contractor_folders WHERE contractor_folder_id=$1', [contractorFolderId]);
      const workCount = current?.work_count || 1;
      if (workIndex > workCount) throw Object.assign(new Error('Esta obra não está incluída na quantidade configurada.'), { status: 400, expose: true });
      const workFolders = current?.work_folders || [];
      const work = workFolders.find((item) => Number(item.index) === workIndex);
      if (!work?.folderId) throw Object.assign(new Error(`Defina primeiro a pasta da Obra ${workIndex}.`), { status: 400, expose: true });
      const folderNotFound = req.body.folderNotFound === true;
      const folder = !folderNotFound && folderId ? await assertDriveDescendant(await getAccessToken(), String(folderId), work.folderId) : null;
      const idKey = `${employeeStatus}FolderId`;
      const nameKey = `${employeeStatus}FolderName`;
      const stateKey = `${employeeStatus}FolderState`;
      const updatedWorkFolders = workFolders.map((item) => Number(item.index) === workIndex
        ? { ...item, [idKey]: folder?.id || null, [nameKey]: folder?.name || null, [stateKey]: folderNotFound ? 'not-found' : null } : item);
      const { rows: [assignment] } = await pool.query(
        `UPDATE google_drive_contractor_folders SET work_folders=$1::jsonb,updated_by_user_id=$2,updated_at=now()
         WHERE contractor_folder_id=$3
         RETURNING work_count AS "workCount",work_folders AS "workFolders"`,
        [JSON.stringify(updatedWorkFolders), req.user.id, contractorFolderId],
      );
      res.json(assignment);
      return;
    }
    throw Object.assign(new Error('Tipo de configuração inválido.'), { status: 400, expose: true });
  }));

  app.get('/api/drive/files/:id', asyncRoute(async (req, res) => {
    if (req.user?.role !== 'admin') {
      throw Object.assign(new Error('A consulta direta de arquivos do Drive está disponível somente para administradores.'), { status: 403, expose: true });
    }
    const accessToken = await getAccessToken();
    const fileId = encodeURIComponent(req.params.id);
    const response = await googleRequest(`${DRIVE_API}/files/${fileId}?fields=${encodeURIComponent('id,name,mimeType,modifiedTime,webViewLink,parents,size,description')}`, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    res.set('Cache-Control', 'no-store');
    res.json(await response.json());
  }));

  app.get('/api/drive/search', asyncRoute(async (req, res) => {
    if (req.user?.role !== 'admin') {
      throw Object.assign(new Error('A busca geral do Drive está disponível somente para administradores.'), { status: 403, expose: true });
    }
    const term = String(req.query.q || '').trim();
    if (term.length < 2 || term.length > 120) return res.json({ files: [] });
    const accessToken = await getAccessToken();
    const q = `name contains '${escapeDriveQuery(term)}' and trashed=false`;
    const result = await listDriveFiles(accessToken, q, req.query.pageToken ? String(req.query.pageToken) : undefined);
    res.set('Cache-Control', 'no-store');
    res.json(result);
  }));
}
