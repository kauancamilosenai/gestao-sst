const STORAGE_KEY = 'gestao-sst-demo-v1';
const ACCESSIBILITY_STORAGE_KEY = 'gestao-sst-accessibility-v1';
const SYSTEM_PREFERENCES_STORAGE_KEY = 'gestao-sst-system-preferences-v1';
const API_BASE = '/api';
const currentRole = document.body.dataset.userRole || 'viewer';
const isAdmin = currentRole === 'admin';
const canManageRecords = isAdmin || currentRole === 'manager';
const canManageNotifications = canManageRecords;
const DEFAULT_DRIVE_VALIDITY_RULES = [
  { name: 'Ficha Registro', number: '1', months: 0 }, { name: 'Ordem de Serviço', number: '2', months: 12 },
  { name: 'ASO', number: '3', months: 12 }, { name: 'Ficha de EPI', number: '4', months: 6 },
  { name: 'Termo de Uniforme', number: '5', months: 12 }, { name: 'NR18', number: '8', months: 12 },
  { name: 'Outras', number: 'N/A', months: 24 },
];
let driveValidityRules = DEFAULT_DRIVE_VALIDITY_RULES.map((rule) => ({ ...rule }));

const todayISO = () => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
};
const addDays = (isoDate, days) => {
  const date = new Date(`${isoDate}T12:00:00`);
  date.setDate(date.getDate() + days);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
};

function addYears(isoDate, years = 2) {
  const [year, month, day] = isoDate.slice(0, 10).split('-').map(Number);
  const targetYear = year + years;
  const lastDay = new Date(targetYear, month, 0).getDate();
  return `${targetYear}-${String(month).padStart(2, '0')}-${String(Math.min(day, lastDay)).padStart(2, '0')}`;
}

function addMonths(isoDate, months = 2) {
  const [year, month, day] = isoDate.split('-').map(Number);
  const target = new Date(year, month - 1 + months, 1);
  const lastDay = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate();
  return `${target.getFullYear()}-${String(target.getMonth() + 1).padStart(2, '0')}-${String(Math.min(day, lastDay)).padStart(2, '0')}`;
}

const driveFolderUrl = (folderId) => folderId
  ? `https://drive.google.com/drive/folders/${encodeURIComponent(folderId)}`
  : '';
const driveFolderLink = (folderId, label = 'Abrir no Drive', className = 'row-access-button full') => folderId
  ? `<a class="${className}" href="${driveFolderUrl(folderId)}" target="_blank" rel="noopener noreferrer" onclick="event.stopPropagation()">${label}</a>`
  : '';

function initialState() {
  const companies = [
    { id: 'c1', name: 'Alvorada Construções', cnpj: '18.452.903/0001-20', status: 'active', drivePath: 'Alvorada Construções' },
    { id: 'c2', name: 'Horizonte Serviços', cnpj: '42.817.631/0001-09', status: 'active', drivePath: 'Horizonte Serviços' },
    { id: 'c3', name: 'Pioneira Engenharia', cnpj: '09.338.214/0001-72', status: 'inactive', drivePath: 'Pioneira Engenharia' },
  ];
  const employees = [
    { id: 'e1', fullName: 'Ana Paula Martins', jobTitle: 'Técnica de segurança', birthDate: '1991-04-18', companyId: 'c1', status: 'active', drivePath: 'Funcionários ativos/Ana Paula Martins', history: [{ companyId: 'c1', startDate: '2023-05-08', endDate: null }] },
    { id: 'e2', fullName: 'Bruno Souza Lima', jobTitle: 'Eletricista', birthDate: '1987-11-02', companyId: 'c1', status: 'active', drivePath: 'Funcionários ativos/Bruno Souza Lima', history: [{ companyId: 'c1', startDate: '2024-02-14', endDate: null }] },
    { id: 'e3', fullName: 'Camila Rocha Nunes', jobTitle: 'Encarregada de obra', birthDate: '1995-08-09', companyId: 'c2', status: 'active', drivePath: 'Funcionários ativos/Camila Rocha Nunes', history: [{ companyId: 'c2', startDate: '2025-03-12', endDate: null }] },
    { id: 'e4', fullName: 'Diego Pereira Alves', jobTitle: 'Pedreiro', birthDate: '1990-01-26', companyId: 'c2', status: 'inactive', drivePath: 'Funcionários desligados/Diego Pereira Alves', history: [{ companyId: 'c2', startDate: '2024-08-02', endDate: '2026-08-17' }] },
    { id: 'e5', fullName: 'Fernanda Costa Melo', jobTitle: 'Montadora', birthDate: '1993-12-14', companyId: 'c3', status: 'inactive', drivePath: 'Funcionários desligados/Fernanda Costa Melo', history: [{ companyId: 'c3', startDate: '2022-04-04', endDate: '2025-12-19' }] },
  ];
  const rawDocuments = [
    ['e1', 'NR-35', '2024-11-24', true], ['e1', 'ASO', '2025-04-10', false], ['e1', 'Ficha de EPI', '2023-06-10', false], ['e1', 'Ordem de serviço', '2025-10-01', false],
    ['e2', 'NR-06', '2024-09-01', true], ['e2', 'NR-10', '2026-02-04', true], ['e2', 'Termo de uniforme', '2024-10-29', false], ['e2', 'ASO', '2025-07-12', false],
    ['e3', 'Autorização para trabalho em altura', '2024-11-05', true], ['e3', 'NR-18', '2026-10-15', true], ['e3', 'Ficha de EPI', '2026-08-25', false], ['e3', 'NR-06', '2026-06-07', true],
    ['e4', 'NR-06', '2025-03-10', true], ['e4', 'ASO', '2024-04-12', false],
    ['e5', 'NR-12', '2024-08-12', true], ['e5', 'Termo de uniforme', '2025-01-20', false],
  ];
  const documents = rawDocuments.map(([employeeId, type, issueDate, isTraining], index) => ({
    id: `d${index + 1}`, employeeId, type, issueDate, expiresOn: addYears(issueDate), manual: false, isTraining,
    fileName: `${issueDate.split('-').reverse().join('.')} - ${type.toUpperCase()}.png`,
  }));
  return {
    companies, employees, documents,
    notifications: {
      enabled: false,
      recipients: '',
      subject: 'Documentos próximos do vencimento',
      intro: 'Olá, equipe. Segue o resumo semanal de documentos que precisam de acompanhamento.',
      daysBefore: 60,
      frequency: 'weekly',
      sendTime: '09:00',
      disabledDays: [0, 6],
    },
  };
}

function loadState() {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved) {
      const parsed = JSON.parse(saved);
      const defaults = initialState();
      return { ...defaults, ...parsed, notifications: { ...defaults.notifications, ...(parsed.notifications || {}) } };
    }
  } catch { /* Usa os exemplos iniciais se o armazenamento estiver indisponível. */ }
  return initialState();
}

let data = loadState();
let page = 'home';
let drawer = null;
let drawerReturn = null;
let record = null;
let companyTab = 'active';
let showCompanyForm = false;
let showEmployeeForm = false;
let showCompanyEmployeeForm = false;
let showDocumentForm = false;
let openDocumentFolders = new Set();
const EMPLOYEE_PAGE_SIZE = 50;
let employeePage = 1;
let employeeFilters = { search: '', companyId: '', status: 'active-pj', documentState: '', validity: 'attention' };
let companyFilters = { search: '', status: 'active' };
let expiryDrafts = {};
let systemPreferences = loadSystemPreferences();
let accessibilityPreferences = loadAccessibilityPreferences();
let activeSessions = [];
let sessionsLoadError = '';
let systemHealthStatus = 'Verificando conexão…';
let settingsDataLoading = false;
let settingsDataLoaded = false;
let settingsDataPromise = null;
let remoteDataLoaded = false;
let remoteDataLoadError = '';
let inspectionReports = [];
let inspectionReportsLoaded = false;
let inspectionReportsLoading = false;
let inspectionReportsError = '';
let editingInspectionReportId = null;
const INSPECTION_STAGE_OPTIONS = ['Fundação', 'Estrutura', 'Alvenaria', 'Cobertura', 'Instalações elétricas', 'Instalações hidrossanitárias', 'Fachada', 'Revestimentos', 'Impermeabilização', 'Esquadrias', 'Acabamentos', 'Pintura', 'Urbanização', 'Limpeza final'];
let driveContractorFolders = { active: [], archived: [], contractorRoot: null, archive: null };
let driveContractorFoldersError = '';
let driveWorksDirectory = { worksRoot: null, folders: [], archiveRoot: null, archivedFolders: [] };
let driveWorksLoaded = false;
let driveWorksLoading = false;
let driveWorksError = '';
let driveWorksSearch = '';
let driveWorksTab = 'active';
let driveWorkView = { workRootId: '', workName: '', folderId: '', folderName: '', folderTrail: [], entries: [], loading: false, error: '', ignored: false, archived: false, workCount: 1, workFolders: [] };
let driveConnected = false;
let gmailConnected = false;
let driveEmployeeDirectory = { employees: [], assignments: [], errors: [], loading: false, loaded: false, error: '', companyFolderIdsKey: '', validityByEmployee: {}, validityLoading: false, validityLoaded: false, validityDate: '', validityErrors: [], generation: 0 };
const driveRevalidatingCompanies = new Set();
const individuallyRevalidatedDriveCompanies = new Set();
let driveValidityProgress = { phase: 'idle', completed: 0, total: 0, errorCount: 0 };
let driveValidityTimer = null;
const DRIVE_SCAN_TIMES_KEY = 'gestao-sst-drive-scan-times-v1';
let backgroundPreloadPromise = null;
let driveCompanyView = { companyFolderId: '', companyName: '', parentFolderId: '', folderId: '', folderName: '', folderTrail: [], entries: [], loading: false, error: '', assignments: { workCount: 1, workFolders: [], ignored: false }, assignmentsLoading: false, permittedFolderRootId: '', viewingAssignmentType: '', employeeFolderStatuses: {}, employeeFolderStatusesLoading: false, documentFolderStatuses: {}, documentFolderStatusesLoading: false, returnPage: 'companies', returnRecord: null, ignored: false };
const driveQuickPreviewCache = new Map();
let driveQuickPreviewHoverTimer = null;
const DRIVE_QUICK_PREVIEW_CACHE_MS = 10000;

function loadSystemPreferences() {
  try {
    const saved = JSON.parse(localStorage.getItem(SYSTEM_PREFERENCES_STORAGE_KEY) || '{}');
    return { dateFormat: saved.dateFormat === 'iso' ? 'iso' : 'br' };
  } catch {
    return { dateFormat: 'br' };
  }
}

function loadAccessibilityPreferences() {
  try {
    const saved = JSON.parse(localStorage.getItem(ACCESSIBILITY_STORAGE_KEY) || '{}');
    return {
      textSize: Number.isInteger(saved.textSize) && saved.textSize >= 0 && saved.textSize <= 4 ? saved.textSize : (saved.largeText ? 3 : 2),
      highContrast: Boolean(saved.highContrast),
      reducedMotion: Boolean(saved.reducedMotion),
      darkTheme: Boolean(saved.darkTheme),
    };
  } catch {
    return { largeText: false, highContrast: false, reducedMotion: false, darkTheme: false };
  }
}

function applyAccessibilityPreferences() {
  document.body.dataset.textSize = String(accessibilityPreferences.textSize);
  document.body.classList.toggle('accessibility-high-contrast', accessibilityPreferences.highContrast);
  document.body.classList.toggle('accessibility-reduced-motion', accessibilityPreferences.reducedMotion);
  document.body.classList.toggle('accessibility-dark-theme', accessibilityPreferences.darkTheme);
}

applyAccessibilityPreferences();

const main = document.querySelector('#main-content');
const overlayRoot = document.querySelector('#overlay-root');
const toastRoot = document.querySelector('#toast-root');
const sidebar = document.querySelector('#sidebar');
const mobileNavScrim = document.querySelector('#mobile-nav-scrim');

function setMobileNav(open) {
  sidebar.classList.toggle('mobile-open', open);
  mobileNavScrim.classList.toggle('visible', open);
  const menuButton = document.querySelector('.mobile-menu-button');
  menuButton.setAttribute('aria-expanded', String(open));
  menuButton.setAttribute('aria-label', open ? 'Fechar menu' : 'Abrir menu');
}

const companyById = (id) => data.companies.find((company) => company.id === id);
const employeeById = (id) => data.employees.find((employee) => employee.id === id);
const companyName = (id) => companyById(id)?.name || 'Sem empreiteira';
const companyNameKey = (name) => String(name || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('pt-BR').replace(/\s+/g, ' ').trim();
function linkDriveFoldersToCompanies() {
  const ignoredFolderIds = new Set(driveContractorFolders.ignoredFolderIds || []);
  const candidates = [
    ...(driveContractorFolders.active || []).map((folder) => ({ ...folder, driveArchive: false, driveParentFolderId: driveContractorFolders.contractorRoot?.id || '' })),
    ...(driveContractorFolders.archived || []).map((folder) => ({ ...folder, driveArchive: true, driveParentFolderId: driveContractorFolders.archive?.id || '' })),
  ];
  for (const company of data.companies) {
    const key = companyNameKey(company.name);
    const preferredArchive = company.status === 'inactive';
    const folder = candidates.find((item) => companyNameKey(item.name) === key && item.driveArchive === preferredArchive)
      || candidates.find((item) => companyNameKey(item.name) === key);
    Object.assign(company, {
      driveFolderId: folder?.id || '', driveFolderName: folder?.name || '',
      driveParentFolderId: folder?.driveParentFolderId || '', driveArchive: folder?.driveArchive || false,
      ignored: folder ? ignoredFolderIds.has(folder.id) : Boolean(company.ignored),
    });
  }
}
function companiesForTable() {
  const ignoredFolderIds = new Set(driveContractorFolders.ignoredFolderIds || []);
  const matchedNames = new Set(data.companies.map((company) => companyNameKey(company.name)));
  const driveOnly = (driveContractorFolders.active || []).filter((folder) => !matchedNames.has(companyNameKey(folder.name))).map((folder) => ({
    id: `drive:${folder.id}`, name: folder.name, cnpj: '', status: 'active', createdByName: '',
    driveFolderId: folder.id, driveFolderName: folder.name,
    driveParentFolderId: driveContractorFolders.contractorRoot?.id || '', driveArchive: false, driveOnly: true, ignored: ignoredFolderIds.has(folder.id),
  }));
  const archivedDriveOnly = (driveContractorFolders.archived || []).filter((folder) => !matchedNames.has(companyNameKey(folder.name))).map((folder) => ({
    id: `drive:${folder.id}`, name: folder.name, cnpj: '', status: 'inactive', createdByName: '',
    driveFolderId: folder.id, driveFolderName: folder.name,
    driveParentFolderId: driveContractorFolders.archive?.id || '', driveArchive: true, driveOnly: true, ignored: ignoredFolderIds.has(folder.id),
  }));
  return [...data.companies, ...driveOnly, ...archivedDriveOnly];
}

async function loadDriveEmployeeDirectory() {
  const companies = companiesForTable().filter((company) => company.driveFolderId);
  const ids = [...new Set(companies.map((company) => company.driveFolderId))];
  const companyFolderIdsKey = ids.slice().sort().join(',');
  if (driveEmployeeDirectory.loading && driveEmployeeDirectory.companyFolderIdsKey === companyFolderIdsKey) return;
  if (driveEmployeeDirectory.loaded && driveEmployeeDirectory.companyFolderIdsKey === companyFolderIdsKey) return;
  if (driveEmployeeDirectory.companyFolderIdsKey !== companyFolderIdsKey) {
    individuallyRevalidatedDriveCompanies.clear();
    driveEmployeeDirectory = { employees: [], assignments: [], errors: [], loading: false, loaded: false, error: '', companyFolderIdsKey, validityByEmployee: {}, validityLoading: false, validityLoaded: false, validityDate: '', validityErrors: [], generation: driveEmployeeDirectory.generation + 1 };
  }
  const generation = driveEmployeeDirectory.generation;
  if (!driveConnected || !companies.length) {
    driveEmployeeDirectory.loaded = true;
    return;
  }
  driveEmployeeDirectory.loading = true;
  driveEmployeeDirectory.error = '';
  if (driveConnected) {
    driveValidityProgress = { phase: 'listing', completed: 0, total: 0, errorCount: 0, startedAt: Date.now(), elapsedMs: 0 };
    startDriveValidityTimer();
    refreshDriveValidityProgress();
  }
  try {
    const results = [];
    for (let offset = 0; offset < ids.length; offset += 100) {
      results.push(await apiRequest(`/drive/employee-directory?companyFolderIds=${encodeURIComponent(ids.slice(offset, offset + 100).join(','))}`));
    }
    if (generation !== driveEmployeeDirectory.generation) return;
    const companyByFolderId = new Map(companies.map((company) => [company.driveFolderId, company]));
    driveEmployeeDirectory.assignments = results.flatMap((result) => result.assignments || []);
    driveEmployeeDirectory.employees = results.flatMap((result) => result.employees || []).map((employee) => {
      const company = companyByFolderId.get(employee.companyFolderId);
      return {
        ...employee,
        directoryKey: `${employee.employeeRootFolderId}::${employee.id}`,
        companyId: company?.id || `drive:${employee.companyFolderId}`,
        companyName: company?.name || 'Empreiteira do Drive',
        ignored: Boolean(company?.ignored),
        status: companyListStatus(company || {}) === 'inactive' ? 'inactive' : employee.employeeStatus,
      };
    });
    driveEmployeeDirectory.errors = results.flatMap((result) => result.errors || []);
  } catch (error) {
    if (generation === driveEmployeeDirectory.generation) driveEmployeeDirectory.error = error.message || 'Não foi possível carregar os colaboradores do Drive.';
  } finally {
    if (generation === driveEmployeeDirectory.generation) {
      driveEmployeeDirectory.loading = false;
      driveEmployeeDirectory.loaded = true;
      if (driveEmployeeDirectory.error) {
        driveValidityProgress = { ...driveValidityProgress, phase: 'error' };
        finishDriveValidityTimer(false);
      }
      if (page === 'employees' || page === 'home') render();
      else if (page === 'companies') refreshDriveContractorValidityCells();
      else if (page === 'drive-company-detail') render();
      if (drawer?.type === 'drive-company') renderDrawer();
      refreshDriveValidityProgress();
    }
  }
}

async function loadDriveEmployeeDirectoryValidity(generation = driveEmployeeDirectory.generation) {
  const today = todayISO();
  if (driveEmployeeDirectory.validityLoading || (driveEmployeeDirectory.validityLoaded && driveEmployeeDirectory.validityDate === today) || !driveEmployeeDirectory.loaded || !driveConnected || driveEmployeeDirectory.error) return;
  const eligibleEmployees = driveEmployeeDirectory.employees.filter((employee) => !employee.ignored && (employee.status === 'active' || employee.status === 'pj'));
  if (!eligibleEmployees.length) {
    driveEmployeeDirectory.validityLoaded = true;
    driveEmployeeDirectory.validityDate = today;
    driveValidityProgress = { phase: 'complete', completed: 0, total: 0, errorCount: 0 };
    finishDriveValidityTimer(true);
    if (page === 'home' || page === 'employees' || page === 'companies') render();
    refreshDriveValidityProgress();
    return;
  }
  driveEmployeeDirectory.validityLoading = true;
  driveEmployeeDirectory.validityErrors = [];
  if (page === 'employees') render();
  try {
    const ids = [...new Set(companiesForTable().filter((company) => company.driveFolderId && !companyIgnored(company) && companyListStatus(company) === 'active').map((company) => company.driveFolderId))];
    const companies = new Map(companiesForTable().filter((company) => company.driveFolderId).map((company) => [company.driveFolderId, company]));
    const results = [];
    let cursor = 0;
    driveValidityProgress = { ...driveValidityProgress, phase: 'validating', completed: 0, total: ids.length, errorCount: 0, startedAt: driveValidityProgress.startedAt || Date.now() };
    if (!driveValidityTimer) startDriveValidityTimer();
    refreshDriveValidityProgress();
    const worker = async () => {
      while (generation === driveEmployeeDirectory.generation) {
        const index = cursor++;
        if (index >= ids.length) return;
        const companyFolderId = ids[index];
        try {
          results.push(await apiRequest(`/drive/employee-directory-validity?companyFolderIds=${encodeURIComponent(companyFolderId)}&today=${encodeURIComponent(today)}`));
        } catch (error) {
          results.push({ roots: [], errors: [{ companyFolderId, message: error.message || 'Não foi possível validar esta empreiteira.' }] });
        }
        if (generation !== driveEmployeeDirectory.generation) return;
        driveValidityProgress.completed += 1;
        driveValidityProgress.errorCount = results.reduce((count, result) => count + (result.errors || []).length, 0);
        driveValidityProgress.currentCompany = companies.get(companyFolderId)?.name || '';
        refreshDriveValidityProgress();
      }
    };
    await Promise.all(Array.from({ length: Math.min(3, ids.length) }, worker));
    if (generation !== driveEmployeeDirectory.generation) return;
    const statuses = {};
    const directoryKeys = new Map(driveEmployeeDirectory.employees.map((employee) => [`${employee.employeeRootFolderId}::${employee.id}`, employee.directoryKey]));
    for (const root of results.flatMap((result) => result.roots || [])) {
      for (const employee of root.employees || []) {
        const key = directoryKeys.get(`${root.employeeRootFolderId}::${employee.id}`);
        if (key) statuses[key] = employee;
      }
    }
    driveEmployeeDirectory.validityByEmployee = statuses;
    driveEmployeeDirectory.validityErrors = results.flatMap((result) => result.errors || []);
    individuallyRevalidatedDriveCompanies.clear();
    driveValidityProgress = { ...driveValidityProgress, phase: 'complete', errorCount: driveEmployeeDirectory.validityErrors.length, currentCompany: '' };
  } catch (error) {
    if (generation === driveEmployeeDirectory.generation) {
      driveEmployeeDirectory.validityErrors = [{ message: error.message || 'Não foi possível verificar a documentação.' }];
      driveValidityProgress = { ...driveValidityProgress, phase: 'error', errorCount: 1 };
    }
  } finally {
    if (generation === driveEmployeeDirectory.generation) {
      driveEmployeeDirectory.validityLoading = false;
      driveEmployeeDirectory.validityLoaded = true;
      driveEmployeeDirectory.validityDate = today;
      finishDriveValidityTimer(driveValidityProgress.phase === 'complete' && !driveValidityProgress.errorCount);
      if (page === 'employees' || page === 'home') render();
      else if (page === 'companies') refreshDriveContractorValidityCells();
      if (drawer?.type === 'drive-company') renderDrawer();
      refreshDriveValidityProgress();
    }
  }
}

async function revalidateDriveCompany(companyFolderId) {
  if (!driveConnected) return showToast('Conecte o Google Drive antes de revalidar.');
  const company = companiesForTable().find((item) => item.driveFolderId === companyFolderId);
  if (!company || companyListStatus(company) !== 'active') return;
  if (driveEmployeeDirectory.loading || driveEmployeeDirectory.validityLoading) {
    return showToast('A verificação inicial ainda está em andamento. Tente novamente quando ela terminar.');
  }
  if (driveRevalidatingCompanies.has(companyFolderId)) return;

  driveRevalidatingCompanies.add(companyFolderId);
  refreshManualSummaryButton();
  document.querySelectorAll('[data-action="revalidate-drive-company"]').forEach((button) => {
    if (button.dataset.id === companyFolderId) {
      button.disabled = true;
      button.textContent = 'Atualizando…';
    }
  });
  try {
    const today = todayISO();
    const [directoryResult, validityResult] = await Promise.all([
      apiRequest(`/drive/employee-directory?companyFolderIds=${encodeURIComponent(companyFolderId)}`, { cache: 'no-store' }),
      apiRequest(`/drive/employee-directory-validity?companyFolderIds=${encodeURIComponent(companyFolderId)}&today=${encodeURIComponent(today)}`, { cache: 'no-store' }),
    ]);
    if (driveEmployeeDirectory.loading || driveEmployeeDirectory.validityLoading) {
      throw new Error('A verificação geral começou durante a atualização. Tente novamente quando ela terminar.');
    }

    const oldEmployees = driveEmployeeDirectory.employees.filter((employee) => employee.companyFolderId === companyFolderId);
    const assignment = (directoryResult.assignments || []).find((item) => item.companyFolderId === companyFolderId)
      || { companyFolderId, workCount: 1, workFolders: [], ignored: false };
    const isIgnored = Boolean(assignment.ignored || companyIgnored(company));
    company.ignored = isIgnored;
    const ignoredFolderIds = new Set(driveContractorFolders.ignoredFolderIds || []);
    if (isIgnored) ignoredFolderIds.add(companyFolderId); else ignoredFolderIds.delete(companyFolderId);
    driveContractorFolders.ignoredFolderIds = [...ignoredFolderIds];
    linkDriveFoldersToCompanies();
    const refreshedEmployees = (directoryResult.employees || []).map((employee) => ({
      ...employee,
      directoryKey: `${employee.employeeRootFolderId}::${employee.id}`,
      companyId: company.id,
      companyName: company.name,
      ignored: isIgnored,
      status: companyListStatus(company) === 'inactive' ? 'inactive' : employee.employeeStatus,
    }));
    const refreshedStatuses = {};
    const directoryKeys = new Map(refreshedEmployees.map((employee) => [`${employee.employeeRootFolderId}::${employee.id}`, employee.directoryKey]));
    for (const root of validityResult.roots || []) {
      for (const employee of root.employees || []) {
        const key = directoryKeys.get(`${root.employeeRootFolderId}::${employee.id}`);
        if (key) refreshedStatuses[key] = employee;
      }
    }

    const nextStatuses = { ...driveEmployeeDirectory.validityByEmployee };
    for (const employee of oldEmployees) delete nextStatuses[employee.directoryKey];
    Object.assign(nextStatuses, refreshedStatuses);
    driveEmployeeDirectory.validityByEmployee = nextStatuses;
    driveEmployeeDirectory.employees = [
      ...driveEmployeeDirectory.employees.filter((employee) => employee.companyFolderId !== companyFolderId),
      ...refreshedEmployees,
    ];
    driveEmployeeDirectory.assignments = [
      ...driveEmployeeDirectory.assignments.filter((item) => item.companyFolderId !== companyFolderId),
      assignment,
    ];
    if (driveCompanyView.companyFolderId === companyFolderId) {
      driveCompanyView.assignments = assignment;
      driveCompanyView.ignored = isIgnored;
    }
    driveEmployeeDirectory.errors = [
      ...driveEmployeeDirectory.errors.filter((error) => error.companyFolderId !== companyFolderId),
      ...(directoryResult.errors || []),
    ];
    driveEmployeeDirectory.validityErrors = [
      ...driveEmployeeDirectory.validityErrors.filter((error) => error.companyFolderId !== companyFolderId),
      ...(validityResult.errors || []),
    ];
    individuallyRevalidatedDriveCompanies.add(companyFolderId);
    driveEmployeeDirectory.validityDate = today;
    render();
    showToast(isIgnored ? `Dados da empreiteira ${company.name} atualizados; verificação ignorada.` : `Validade de ${company.name} atualizada no Drive.`);
  } catch (error) {
    reportApiError(error);
  } finally {
    driveRevalidatingCompanies.delete(companyFolderId);
    refreshManualSummaryButton();
    if (page === 'companies') refreshDriveContractorValidityCells();
    else render();
  }
}

async function refreshDriveCompanyAfterConfigChange(companyFolderId) {
  if (!driveConnected || !companyFolderId) return;
  while (driveEmployeeDirectory.loading || driveEmployeeDirectory.validityLoading || driveRevalidatingCompanies.has(companyFolderId)) {
    await new Promise((resolve) => window.setTimeout(resolve, 100));
  }
  await revalidateDriveCompany(companyFolderId);
}
const companyListStatus = (company) => company.driveFolderId ? (company.driveArchive ? 'inactive' : 'active') : company.status;
const companyIgnored = (company) => Boolean(company?.ignored);
const companyFilterStatus = (company) => companyIgnored(company) ? 'ignored' : companyListStatus(company);
const initials = (name = '') => name.trim().split(/\s+/).slice(0, 2).map((part) => part[0] || '').join('').toUpperCase();
const formatDate = (iso) => {
  if (!iso) return '—';
  const [year, month, day] = iso.slice(0, 10).split('-');
  return systemPreferences.dateFormat === 'iso' ? `${year}-${month}-${day}` : `${day}/${month}/${year}`;
};
const formatInputDate = (iso) => iso ? iso.slice(0, 10) : '';
const expiryStatus = (document) => {
  if (document.expiresOn < todayISO()) return 'expired';
  if (document.expiresOn <= addMonths(todayISO(), 2)) return 'expiring';
  return 'valid';
};
const statusText = (status) => ({ active: 'Ativa', inactive: 'Desligada', valid: 'Em dia', expiring: 'A vencer', expired: 'Vencido' }[status] || status);
function driveFileDateDetails(fileName = '') {
  const match = String(fileName).match(/(?:^|[^\d])(\d{4})[.\/_\-\s](\d{1,2})[.\/_\-\s](\d{1,2})(?!\d)|(?:^|[^\d])(\d{1,2})[.\/_\-\s](\d{1,2})[.\/_\-\s](\d{2,4})(?!\d)/);
  if (!match) return null;
  let year; let month; let day;
  if (match[1]) [, year, month, day] = match;
  else { [, , , , day, month, year] = match; if (year.length === 2) year = `20${year}`; }
  const isoDate = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  const parsed = new Date(`${isoDate}T12:00:00`);
  if (Number.isNaN(parsed.getTime()) || parsed.getFullYear() !== Number(year) || parsed.getMonth() + 1 !== Number(month) || parsed.getDate() !== Number(day)) return null;
  const expiresOn = addYears(isoDate, 2);
  const documentType = String(fileName).replace(match[0], ' ').replace(/\.[^.]+$/, '').replace(/[._\-]+/g, ' ').replace(/\s+/g, ' ').trim().toLocaleLowerCase('pt-BR') || 'documento sem tipo';
  return { issueDate: isoDate, expiresOn, status: expiresOn < todayISO() ? 'expired' : 'valid', documentType };
}
function latestDriveFileIds(files) {
  const latest = new Map();
  for (const file of files) {
    const details = driveFileDateDetails(file.name);
    const type = details?.documentType || String(file.name || '').replace(/\.[^.]+$/, '').replace(/[._\-]+/g, ' ').replace(/\s+/g, ' ').trim().toLocaleLowerCase('pt-BR') || 'documento sem tipo';
    const existing = latest.get(type);
    if (!existing || (details?.issueDate && (!existing.issueDate || details.issueDate > existing.issueDate))) {
      latest.set(type, { fileId: file.id, issueDate: details?.issueDate || null });
    }
  }
  return new Set([...latest.values()].map((item) => item.fileId));
}
const creatorText = (name) => name ? `Adicionado por ${escapeHtml(name)}` : 'Autor não registrado (cadastro anterior)';
const docsForEmployee = (id) => data.documents.filter((document) => document.employeeId === id).sort((a, b) => a.expiresOn.localeCompare(b.expiresOn));
const employeeCounts = (employee) => {
  const docs = docsForEmployee(employee.id);
  return { total: docs.length, expired: docs.filter((item) => expiryStatus(item) === 'expired').length, expiring: docs.filter((item) => expiryStatus(item) === 'expiring').length };
};
function internalEmployeeValidity(employee) {
  if (companyIgnored(companyById(employee.companyId))) return { label: 'Ignorado', className: 'inactive', detail: 'Empreiteira excluída da verificação pelo administrador' };
  if (employee.status === 'inactive' || companyListStatus(companyById(employee.companyId) || {}) === 'inactive') return { label: 'Desligado', className: 'inactive', detail: 'Colaborador desligado; análise de documentos ignorada' };
  const latestByType = new Map();
  for (const document of docsForEmployee(employee.id)) {
    const current = latestByType.get(document.type);
    if (!current || document.issueDate > current.issueDate) latestByType.set(document.type, document);
  }
  const latest = [...latestByType.values()];
  if (!latest.length) return { label: 'Sem documentos', className: 'inactive', detail: 'Nenhum documento cadastrado' };
  const expired = latest.filter((document) => expiryStatus(document) === 'expired').length;
  const expiring = latest.filter((document) => expiryStatus(document) === 'expiring').length;
  if (expired) return { label: 'Inválido', className: 'expired', detail: `${expired} documento(s) vencido(s)` };
  if (expiring) return { label: 'A vencer', className: 'expiring', detail: `${expiring} documento(s) próximo(s) do vencimento` };
  return { label: 'Válido', className: 'valid', detail: 'Documentos mais recentes dentro do prazo' };
}
function driveEmployeeValidity(employee) {
  if (employee.ignored) return { label: 'Ignorado', className: 'inactive', detail: 'Empreiteira excluída da verificação pelo administrador' };
  if (employee.status === 'inactive') return { label: 'Desligado', className: 'inactive', detail: 'Colaborador desligado; análise de documentos ignorada' };
  const result = driveEmployeeDirectory.validityByEmployee[employee.directoryKey];
  if (!result && (driveEmployeeDirectory.validityLoading || (!driveEmployeeDirectory.validityLoaded && driveConnected))) return { label: 'Verificando…', className: 'inactive', detail: 'Analisando a documentação' };
  if (!result) return { label: 'Não verificado', className: 'inactive', detail: 'Não foi possível verificar esta pasta' };
  if (!result.complete) return { label: 'Parcial', className: 'expiring', detail: 'A análise não percorreu todas as pastas' };
  if (result.invalid) return {
    label: 'Inválido',
    invalidCount: Number(result.invalid) || 0,
    className: 'expired',
    detail: `${result.invalid} tipo(s) inválido(s)`,
  };
  if (result.noDate) return result.valid ? { label: 'Revisar', className: 'expiring', detail: `${result.noDate} tipo(s) sem data` } : { label: 'Sem data', className: 'expiring', detail: 'Nenhuma data encontrada nos documentos' };
  if (result.expiring) return { label: 'Válido', className: 'valid', detail: `${(Number(result.valid) || 0) + (Number(result.expiring) || 0)} tipo(s) dentro do prazo · ${result.expiring} vence(m) em até 2 meses` };
  if (result.valid) return { label: 'Válido', className: 'valid', detail: `${result.valid} tipo(s) válido(s)` };
  if (result.ignoredFolders) return { label: 'Ignorado', className: 'inactive', detail: 'Somente pastas fora da análise' };
  return { label: 'Sem documentos', className: 'inactive', detail: 'Nenhum documento encontrado' };
}
function matchesEmployeeValidityFilter(employee, isDriveEmployee = false) {
  if (!employeeFilters.validity) return true;
  const validity = isDriveEmployee ? driveEmployeeValidity(employee) : internalEmployeeValidity(employee);
  if (validity.label === 'Desligado' || validity.label === 'Ignorado') return false;
  return employeeFilters.validity === 'valid' ? validity.label === 'Válido' : validity.label !== 'Válido';
}

function persist() {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify({ notifications: data.notifications })); }
  catch { showToast('Não foi possível salvar as configurações neste navegador.'); }
}

function persistSystemPreferences() {
  try { localStorage.setItem(SYSTEM_PREFERENCES_STORAGE_KEY, JSON.stringify(systemPreferences)); }
  catch { showToast('Não foi possível salvar a preferência neste navegador.'); }
}

async function apiRequest(path, options = {}) {
  const response = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });
  const payload = response.status === 204 ? null : await response.json().catch(() => null);
  if (!response.ok) throw new Error(payload?.error || `Falha na API (${response.status}).`);
  return payload;
}

async function safeLoadDriveStatus() {
  try { await loadDriveStatus(); }
  catch (error) { console.warn('Google Drive indisponível:', error.message); }
}

async function loadRemoteData() {
  try {
    const [contractors, employees] = await Promise.all([
      apiRequest('/contractors'), apiRequest('/employees'),
    ]);
    if (!Array.isArray(contractors) || !Array.isArray(employees)) {
      throw new Error('A API respondeu, mas retornou os registros em um formato inesperado.');
    }
    const [histories, documentLists] = await Promise.all([
      Promise.all(employees.map((employee) => apiRequest(`/employees/${employee.id}/history`))),
      Promise.all(employees.map((employee) => apiRequest(`/employees/${employee.id}/documents`))),
    ]);
    if (histories.some((items) => !Array.isArray(items)) || documentLists.some((items) => !Array.isArray(items))) {
      throw new Error('A API não conseguiu carregar o histórico ou os documentos dos colaboradores.');
    }
    data.companies = contractors.map((item) => ({
      id: item.id, name: item.name, cnpj: item.cnpj || '', status: item.status, ignored: Boolean(item.ignored), createdByName: item.created_by_name || '', drivePath: '',
    }));
    data.employees = employees.map((item, index) => ({
      id: item.id, fullName: item.full_name, jobTitle: item.job_title || '',
      birthDate: item.birth_date || '', companyId: item.contractor_id, status: item.status, createdByName: item.created_by_name || '', drivePath: '',
      history: histories[index].map((link) => ({
        companyId: link.contractor_id,
        startDate: String(link.started_on).slice(0, 10),
        endDate: link.ended_on ? String(link.ended_on).slice(0, 10) : null,
        createdByName: link.created_by_name || '',
      })),
    }));
    data.documents = documentLists.flat().map((item) => ({
      id: item.id, employeeId: item.employee_id, type: item.document_type,
      issueDate: String(item.issue_date).slice(0, 10), expiresOn: String(item.expires_on).slice(0, 10),
      manual: item.manual_expiry, isTraining: item.is_training, createdByName: item.created_by_name || '',
      fileName: 'Criado no Gestão SST',
    }));
    driveContractorFolders = { active: [], archived: [], contractorRoot: null, archive: null };
    driveContractorFoldersError = '';
    driveConnected = false;
    try {
      const driveStatus = await apiRequest('/drive/status');
      driveConnected = Boolean(driveStatus.connected);
      if (driveConnected) driveContractorFolders = await apiRequest('/drive/contractors');
    } catch (error) { driveContractorFoldersError = error.message || 'Não foi possível consultar as pastas de empreiteiras no Drive.'; }
    linkDriveFoldersToCompanies();
    remoteDataLoaded = true;
    remoteDataLoadError = '';
    updateDataBanner('connected');
    render();
    void preloadBackgroundData();
    return data;
  } catch (error) {
    remoteDataLoadError = error.message || 'Falha ao carregar os dados do PostgreSQL.';
    updateDataBanner('error');
    render();
    throw error;
  }
}

function updateDataBanner(status) {
  const banner = document.querySelector('#demo-banner');
  const statusText = document.querySelector('#demo-status-text');
  const details = document.querySelector('#demo-status-details');
  if (!banner || !statusText || !details) return;
  banner.dataset.status = status;
  if (status === 'connected') {
    statusText.textContent = 'PostgreSQL conectado';
    details.textContent = data.companies.length || data.employees.length
      ? `${data.companies.length} empreiteira(s) · ${data.employees.length} colaborador(es) · ${data.documents.length} documento(s)`
      : 'Conexão confirmada; ainda não há registros cadastrados.';
  } else {
    statusText.textContent = status === 'loading' ? 'Conectando ao PostgreSQL…' : 'Falha ao carregar os dados';
    details.textContent = status === 'error' ? remoteDataLoadError : '';
  }
}

function reportApiError(error) {
  showToast(error?.message || 'Não foi possível falar com a API.');
}

function showToast(message) {
  toastRoot.innerHTML = `<div class="toast">${escapeHtml(message)}</div>`;
  window.clearTimeout(showToast.timer);
  showToast.timer = window.setTimeout(() => { toastRoot.innerHTML = ''; }, 4200);
}

function render() {
  if (page === 'drive-company-config' && !canManageRecords) page = 'drive-company-detail';
  if (page === 'drive-work-config' && !canManageRecords) page = 'drive-work-detail';
  const activeSection = page === 'gmail-settings' ? 'settings' : page === 'company-detail' || page === 'drive-company-config' || (page === 'drive-company-detail' && driveCompanyView.returnPage !== 'employees') ? 'companies' : page === 'drive-work-detail' || page === 'drive-work-config' ? 'works' : page === 'employee-detail' || (page === 'drive-company-detail' && driveCompanyView.returnPage === 'employees') ? 'employees' : page === 'technical-create' ? 'technical' : page;
  document.querySelectorAll('.nav-link').forEach((link) => link.classList.toggle('active', link.dataset.page === activeSection));
  document.querySelector('#nav-company-count').textContent = remoteDataLoaded ? companiesForTable().filter((company) => !companyIgnored(company) && companyListStatus(company) === 'active').length : '…';
  document.querySelector('#nav-work-count').textContent = driveWorksLoaded ? (driveWorksDirectory.folders || []).filter((work) => !(driveWorksDirectory.ignoredFolderIds || []).includes(work.id)).length : '…';
  document.querySelector('#nav-employee-count').textContent = remoteDataLoaded ? data.employees.filter((employee) => employee.status === 'active').length + driveEmployeeDirectory.employees.filter((employee) => employee.status === 'active' || employee.status === 'pj').length : '…';
  document.querySelector('.button-drive')?.toggleAttribute('hidden', !isAdmin);
  if (!remoteDataLoaded) {
    main.innerHTML = `<section class="surface data-load-state"><strong>${remoteDataLoadError ? 'Não foi possível carregar os registros' : 'Carregando os dados do PostgreSQL…'}</strong><p>${escapeHtml(remoteDataLoadError || 'Aguarde enquanto consultamos empreiteiras, colaboradores e documentos.')}</p>${remoteDataLoadError ? '<button class="button button-light" type="button" data-action="reload-data">Tentar novamente</button>' : ''}</section>`;
    renderDrawer();
    return;
  }
  const companyDetail = page === 'company-detail' ? companyById(record?.id) : null;
  const employeeDetail = page === 'employee-detail' ? employeeById(record?.id) : null;
  const sectionName = page === 'gmail-settings' ? 'Avisos de vencimento' : activeSection === 'home' ? 'Visão geral' : activeSection === 'companies' ? 'Empreiteiras' : activeSection === 'works' ? 'Obras' : activeSection === 'employees' ? 'Colaboradores' : activeSection === 'technical' ? 'Área Técnica' : 'Configurações';
  document.querySelector('#breadcrumb-current').textContent = page === 'drive-work-detail' || page === 'drive-work-config' ? `Obras / ${driveWorkView.workName}${page === 'drive-work-config' ? ' / Configurar' : driveWorkView.folderId !== driveWorkView.workRootId ? ` / ${[...driveWorkView.folderTrail.map((item) => item.name), driveWorkView.folderName].filter(Boolean).join(' / ')}` : ''}` : companyDetail ? `Empreiteiras / ${companyDetail.name}`
    : page === 'drive-company-detail' ? `${driveCompanyView.returnPage === 'employees' ? 'Colaboradores' : 'Empreiteiras'} / ${driveCompanyView.companyName}${driveCompanyView.driveEmployee ? ` / ${driveCompanyView.driveEmployee.name}` : ''}`
      : page === 'drive-company-config' ? `Empreiteiras / ${driveCompanyView.companyName} / Configurar`
      : page === 'technical-create' ? 'Área Técnica / Novo relatório'
      : employeeDetail ? `Colaboradores / ${employeeDetail.fullName}` : sectionName;
  document.querySelector('#page-title').textContent = page === 'drive-work-detail' ? driveWorkView.workName : page === 'drive-work-config' ? 'Configurar Obra' : page === 'drive-company-config' ? 'Configurar Empreiteira' : companyDetail?.name || (page === 'drive-company-detail' ? (driveCompanyView.driveEmployee?.name || driveCompanyView.companyName) : '') || employeeDetail?.fullName
    || (page === 'home' ? 'Bom dia, equipe' : page === 'technical-create' ? 'Novo relatório' : sectionName);
  main.innerHTML = page === 'home' ? renderDashboard()
    : page === 'companies' ? renderCompanies()
    : page === 'works' ? renderWorks()
    : page === 'drive-work-detail' ? renderDriveWorkPage()
    : page === 'drive-work-config' ? renderDriveWorkConfigPage()
    : page === 'employees' ? renderEmployees()
    : page === 'gmail-settings' ? renderGmailSettingsPage()
    : page === 'technical' ? renderTechnicalArea()
    : page === 'technical-create' ? renderInspectionReportForm()
    : page === 'settings' ? renderSystemSettings()
    : page === 'company-detail' ? renderCompanyPage(companyDetail)
    : page === 'drive-company-detail' ? renderDriveCompanyPage()
    : page === 'drive-company-config' ? renderDriveCompanyConfigPage()
    : renderEmployeePage(employeeDetail);
  main.classList.remove('content-enter');
  void main.offsetWidth;
  main.classList.add('content-enter');
  renderDrawer();
  if (page === 'settings') loadSettingsData();
  if (page === 'gmail-settings') refreshManualSummaryButton();
  if (page === 'technical' && !inspectionReportsLoaded && !inspectionReportsLoading && !inspectionReportsError) void loadInspectionReports();
  if ((page === 'works' || page === 'technical' || page === 'technical-create') && !driveWorksLoaded && !driveWorksLoading && !driveWorksError) void loadDriveWorks();
  if (page === 'companies' || page === 'employees') void preloadBackgroundData();
}

function contractorDriveValidityView(company) {
  if (companyIgnored(company)) return { label: 'Ignorada', detail: 'Empreiteira excluída da verificação por configuração do administrador', className: 'inactive' };
  if (!company.driveFolderId) return { label: 'Sem Drive', detail: 'Sem pasta vinculada', className: 'inactive' };
  if (companyListStatus(company) === 'inactive') return { label: 'Desligado', detail: 'Empreiteira encerrada; análise de documentos ignorada', className: 'inactive' };
  if (!driveConnected) return { label: 'Drive desconectado', detail: 'Conecte o Drive para consultar a validade', className: 'inactive' };
  const individuallyRevalidated = individuallyRevalidatedDriveCompanies.has(company.driveFolderId);
  if (driveEmployeeDirectory.error && !individuallyRevalidated) return { label: 'Falha na verificação', detail: driveEmployeeDirectory.error, className: 'expiring' };
  if ((!driveEmployeeDirectory.loaded || driveEmployeeDirectory.loading || !driveEmployeeDirectory.validityLoaded || driveEmployeeDirectory.validityLoading) && !individuallyRevalidated) {
    return { label: 'Verificando…', detail: 'Analisando colaboradores ativos e PJ', className: 'inactive' };
  }
  const assignment = driveEmployeeDirectory.assignments.find((item) => item.companyFolderId === company.driveFolderId);
  const workCount = Math.max(1, Number(assignment?.workCount) || 1);
  const works = Array.from({ length: workCount }, (_, index) => assignment?.workFolders?.find((work) => Number(work.index) === index + 1) || { index: index + 1 });
  const categories = works.flatMap((work) => ['active', 'pj'].map((status) => ({ work, status })));
  const configured = categories.filter(({ work, status }) => work[`${status}FolderId`] || work[`${status}FolderState`] === 'not-found');
  if (!configured.length) return { label: 'Não configurado', detail: 'Pastas de colaboradores ativos e PJ não selecionadas', className: 'inactive' };
  const scannedRootIds = new Set(configured.map(({ work, status }) => work[`${status}FolderId`]).filter(Boolean));
  const rootErrors = [...driveEmployeeDirectory.errors, ...driveEmployeeDirectory.validityErrors]
    .filter((error) => error.employeeRootFolderId
      ? scannedRootIds.has(error.employeeRootFolderId)
      : !error.companyFolderId || error.companyFolderId === company.driveFolderId && ['active', 'pj'].includes(error.employeeStatus));
  if (rootErrors.length) return { label: 'Verificação parcial', detail: `${rootErrors.length} pasta(s) não puderam ser consultadas`, className: 'expiring' };
  const summaries = configured.map(({ work, status }) => driveEmployeeRootValidity(work, status));
  const totals = summaries.reduce((result, summary) => {
    result.valid += Number(summary.valid) || 0;
    result.invalid += Number(summary.invalid) || 0;
    result.noDate += Number(summary.noDate) || 0;
    result.expiring += Number(summary.expiring) || 0;
    result.files += Number(summary.files) || 0;
    result.employees += Number(summary.employees) || 0;
    result.ignoredFolders += Number(summary.ignoredFolders) || 0;
    if (summary.label === 'Verificação parcial' || summary.label === 'Verificando…') result.incomplete = true;
    if (summary.label === 'Sem documentos') result.empty = true;
    return result;
  }, { valid: 0, invalid: 0, noDate: 0, expiring: 0, files: 0, employees: 0, ignoredFolders: 0, incomplete: false, empty: false });
  const expectedRoots = workCount + works.filter((work) => work.pjFolderId || work.pjFolderState === 'not-found').length;
  const detail = `${totals.valid} válido(s) · ${totals.invalid} inválido(s) · ${totals.noDate} sem data`;
  if (totals.invalid || totals.empty) return { label: 'Inválido', detail, className: 'expired', employeeCount: totals.employees };
  if (totals.noDate) return { label: 'Revisar', detail, className: 'expiring', employeeCount: totals.employees };
  if (totals.incomplete || configured.length < expectedRoots) return { label: 'Verificação parcial', detail, className: 'expiring', employeeCount: totals.employees };
  if (totals.expiring) return { label: 'A vencer', detail, className: 'expiring', employeeCount: totals.employees };
  if (!totals.files && totals.ignoredFolders) return { label: 'Ignorado', detail, className: 'inactive', employeeCount: totals.employees };
  if (!totals.files) return { label: 'Sem documentos', detail, className: 'expired', employeeCount: totals.employees };
  return { label: 'Tudo válido', detail, className: 'valid', employeeCount: totals.employees };
}

function refreshDriveContractorValidityCells() {
  const visibleCompanies = new Map(companiesForTable().map((company) => [company.driveFolderId || '', company]));
  document.querySelectorAll('[data-drive-workers-for]').forEach((cell) => {
    const company = visibleCompanies.get(cell.dataset.driveWorkersFor);
    if (company) cell.textContent = driveContractorWorkerCount(company, contractorDriveValidityView(company));
  });
  document.querySelectorAll('[data-drive-validity-for]').forEach((cell) => {
    if (!cell.dataset.driveValidityFor) return;
    const company = visibleCompanies.get(cell.dataset.driveValidityFor);
    if (!company) return;
    const validity = contractorDriveValidityView(company);
    cell.innerHTML = `<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap"><span class="pill ${validity.className}">${validity.label}</span>${renderDriveRevalidateButton(company)}</div><small class="record-author">${escapeHtml(validity.detail)}</small>`;
  });
}

function driveContractorWorkerCount(company, validity = contractorDriveValidityView(company)) {
  if (!company.driveFolderId) return data.employees.filter((employee) => employee.companyId === company.id).length;
  if (Number.isFinite(validity.employeeCount)) return validity.employeeCount;
  if (!driveEmployeeDirectory.loaded) return '—';
  return driveEmployeeDirectory.employees.filter((employee) => employee.companyFolderId === company.driveFolderId
    && (employee.status === 'active' || employee.status === 'pj')).length;
}

function renderSystemSettings() {
  const user = loggedInUser;
  const roleName = ({ admin: 'Administrador', manager: 'Gestor', viewer: 'Consulta' })[user?.role] || 'Usuário';
  const userName = user?.fullName || 'Usuário';
  const email = user?.email || '';
  const preferenceCount = Object.values(accessibilityPreferences).filter(Boolean).length;
  const preferenceSummary = preferenceCount ? `${preferenceCount} preferência(s) ativa(s)` : 'Padrão';
  const otherSessions = activeSessions.filter((session) => !session.current).length;
  const sessionRows = activeSessions.map((session) => `<div class="settings-session-row"><strong>${session.current ? 'Sessão atual' : 'Outra sessão'}</strong><small>Iniciada em ${formatDateTime(session.created_at)} · expira em ${formatDateTime(session.expires_at)}</small></div>`).join('');
  return `<div class="settings-page">
    <div class="page-lead"><div><div class="eyebrow">SISTEMA</div><p>Perfil, segurança, notificações e preferências de uso.</p></div></div>
    <form class="settings-profile surface" data-form="profile"><span class="avatar settings-profile-avatar">${escapeHtml(initials(userName))}</span><div class="settings-profile-copy"><span class="eyebrow">PERFIL</span><label>Nome de exibição<input name="fullName" value="${escapeHtml(userName)}" maxlength="120" required></label><label>E-mail<input value="${escapeHtml(email)}" disabled></label><span class="pill active">${roleName}</span></div><button class="button button-primary" type="submit">Salvar perfil</button></form>
    <div class="system-settings-grid">
      <section class="surface system-settings-card"><span class="settings-card-icon">♿</span><div><h2>Acessibilidade</h2><p>Texto, contraste e movimento da interface.</p><small>${preferenceSummary}</small></div><button class="button button-light" type="button" data-action="open-accessibility">Abrir preferências</button></section>
      <section class="surface system-settings-card"><span class="settings-card-icon">◷</span><div><h2>Formato de data</h2><p>Escolha como as datas aparecem nas listas e fichas.</p><small>Preferência salva neste navegador</small></div><select class="settings-select" aria-label="Formato de data" data-system-preference="dateFormat"><option value="br" ${systemPreferences.dateFormat === 'br' ? 'selected' : ''}>DD/MM/AAAA</option><option value="iso" ${systemPreferences.dateFormat === 'iso' ? 'selected' : ''}>AAAA-MM-DD</option></select></section>
      <section class="surface system-settings-card"><span class="settings-card-icon">✉</span><div><h2>Gmail e notificações</h2><p>O Gmail ainda não está conectado. Prepare os destinatários e regras do resumo de vencimentos.</p><small>Envio automático indisponível</small></div><button class="button button-light" type="button" data-action="open-settings">Configurar avisos</button></section>
      <section class="surface system-settings-card"><span class="settings-card-icon">◈</span><div><h2>Conta e segurança</h2><p>Seu acesso é individual e protegido por senha.</p><small>Nível de acesso: ${roleName}</small></div><button class="button button-light" type="button" data-auth-action="change-password">Alterar senha</button></section>
      <section class="surface system-settings-card settings-wide-card"><span class="settings-card-icon">▣</span><div><h2>Sessões ativas</h2><p>${sessionsLoadError ? escapeHtml(sessionsLoadError) : sessionsDataMessage()}</p><div class="settings-session-list">${sessionRows || ''}</div></div><button class="button button-light" type="button" data-action="logout-other-sessions" ${otherSessions ? '' : 'disabled'}>Encerrar outras sessões (${otherSessions})</button></section>
      <section class="surface system-settings-card"><span class="settings-card-icon">◉</span><div><h2>Estado do sistema</h2><p>Conexão com o banco de dados.</p><small>${escapeHtml(systemHealthStatus)}</small></div><button class="button button-light" type="button" data-action="refresh-settings">Verificar agora</button></section>
      ${isAdmin ? '<section class="surface system-settings-card"><span class="settings-card-icon">♙</span><div><h2>Usuários do sistema</h2><p>Consulte as contas cadastradas, altere níveis de acesso ou remova usuários.</p><small>Área exclusiva para administradores</small></div><button class="button button-light" type="button" data-auth-action="manage-users">Gerenciar usuários</button></section>' : ''}
    </div>
    <p class="settings-page-note">Preferências de visualização ficam salvas neste navegador. O Gmail ainda não envia mensagens pelo sistema.</p>
  </div>`;
}

function sessionsDataMessage() {
  if (settingsDataLoading) return 'Carregando sessões desta conta…';
  if (!activeSessions.length) return 'Nenhuma sessão ativa foi localizada.';
  return `${activeSessions.length} sessão(ões) ativa(s) nesta conta.`;
}

function formatDateTime(value) {
  if (!value) return '—';
  const date = new Date(value);
  const day = date.toLocaleDateString('pt-BR');
  const dateText = systemPreferences.dateFormat === 'iso' ? day.split('/').reverse().join('-') : day;
  return `${dateText} ${date.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`;
}

async function loadSettingsData(force = false) {
  if (settingsDataLoading) return settingsDataPromise;
  if (settingsDataLoaded && !force) return;
  settingsDataLoading = true;
  sessionsLoadError = '';
  settingsDataPromise = (async () => {
    const [health, sessions] = await Promise.allSettled([apiRequest('/health'), apiRequest('/auth/sessions')]);
    systemHealthStatus = health.status === 'fulfilled' && health.value?.database === 'connected'
      ? 'Banco de dados conectado' : 'Não foi possível verificar a conexão';
    if (sessions.status === 'fulfilled') activeSessions = sessions.value;
    else { activeSessions = []; sessionsLoadError = sessions.reason?.message || 'Não foi possível carregar as sessões.'; }
    settingsDataLoading = false;
    settingsDataLoaded = true;
    settingsDataPromise = null;
    if (page === 'settings') render();
  })();
  return settingsDataPromise;
}

async function preloadBackgroundData() {
  if (backgroundPreloadPromise) return backgroundPreloadPromise;
  backgroundPreloadPromise = (async () => {
    await Promise.all([loadSettingsData(), loadDriveEmployeeDirectory(), loadDriveWorks()]);
    await loadDriveEmployeeDirectoryValidity();
  })().finally(() => { backgroundPreloadPromise = null; });
  return backgroundPreloadPromise;
}

function renderDashboard() {
  const companies = companiesForTable();
  const activeCompanies = companies.filter((company) => !companyIgnored(company) && companyListStatus(company) === 'active').length;
  const inactiveCompanies = companies.filter((company) => !companyIgnored(company) && companyListStatus(company) === 'inactive').length;
  const ignoredCompanies = companies.filter(companyIgnored).length;
  const activeDatabaseEmployees = data.employees.filter((item) => item.status === 'active').length;
  const inactiveDatabaseEmployees = data.employees.length - activeDatabaseEmployees;
  const employeeDirectoryLoaded = driveEmployeeDirectory.loaded;
  const driveCompanyByFolderId = new Map(companies.filter((company) => company.driveFolderId).map((company) => [company.driveFolderId, company]));
  const activeDriveEmployees = driveEmployeeDirectory.employees.filter((employee) => (employee.status === 'active' || employee.status === 'pj')
    && companyListStatus(driveCompanyByFolderId.get(employee.companyFolderId) || {}) === 'active');
  const inactiveDriveEmployees = driveEmployeeDirectory.employees.length - activeDriveEmployees.length;
  const activeEmployees = activeDatabaseEmployees + activeDriveEmployees.length;
  const inactiveEmployees = inactiveDatabaseEmployees + inactiveDriveEmployees;
  const activeDocuments = data.documents.filter((document) => employeeById(document.employeeId)?.status === 'active'
    && companyById(employeeById(document.employeeId)?.companyId)?.status === 'active'
    && !companyIgnored(companyById(employeeById(document.employeeId)?.companyId)));
  const expiredDatabaseDocuments = activeDocuments.filter((document) => expiryStatus(document) === 'expired').length;
  const expiringDatabaseDocuments = activeDocuments.filter((document) => expiryStatus(document) === 'expiring').length;
  const driveValidityLoaded = driveEmployeeDirectory.validityLoaded;
  const driveDocumentCounts = activeDriveEmployees.filter((employee) => !employee.ignored).reduce((counts, employee) => {
    const validity = driveEmployeeDirectory.validityByEmployee[employee.directoryKey];
    const emptyRegistrationFolder = validity?.complete !== false && validity?.registrationFolderFound && !Number(validity?.registrationFiles);
    const noFiles = (Number(validity?.emptyFolders) || 0) + (emptyRegistrationFolder ? 1 : 0);
    counts.expired += Number(validity?.expired) || 0;
    counts.valid += Number(validity?.valid) || 0;
    counts.invalid += Math.max(0, (Number(validity?.invalid) || 0) - (Number(validity?.expired) || 0) - noFiles) + (Number(validity?.noDate) || 0);
    counts.expiring += Number(validity?.expiring) || 0;
    counts.ignored += Number(validity?.ignoredFolders) || 0;
    counts.noFiles += noFiles;
    return counts;
  }, { expired: 0, valid: 0, invalid: 0, expiring: 0, ignored: 0, noFiles: 0 });
  const expired = expiredDatabaseDocuments + driveDocumentCounts.expired;
  const expiring = expiringDatabaseDocuments + driveDocumentCounts.expiring;
  const documentsNeedingAttention = expired + driveDocumentCounts.invalid + driveDocumentCounts.noFiles;
  const documentValidityCounts = [
    { key: 'valid', label: 'Documentos válidos', value: Math.max(0, activeDocuments.length - expiredDatabaseDocuments - expiringDatabaseDocuments) + driveDocumentCounts.valid, color: '#5c9568' },
    { key: 'expired', label: 'Vencidos', value: expiredDatabaseDocuments + driveDocumentCounts.expired, color: '#b8493e' },
    { key: 'invalid', label: 'Inválidos', value: driveDocumentCounts.invalid, color: '#c65b50' },
    { key: 'expiring', label: 'A vencer em até 2 meses', value: expiring, color: '#d19a37' },
    { key: 'ignored', label: 'Ignorados', value: driveDocumentCounts.ignored, color: '#87948a' },
    { key: 'noFiles', label: 'Sem arquivos', value: driveDocumentCounts.noFiles, color: '#b8493e' },
  ];
  const validityPieTotal = documentValidityCounts.reduce((sum, item) => sum + item.value, 0);
  const validityPieSvg = renderValidityPieSvg(documentValidityCounts, validityPieTotal);
  const driveLabel = driveConnected ? ' · Banco + Drive' : '';
  const year = new Date().getFullYear();
  const monthly = Array.from({ length: 12 }, (_, index) => ({ month: index, count: 0 }));
  data.documents.filter((document) => document.isTraining && Number(document.issueDate.slice(0, 4)) === year)
    .forEach((document) => { monthly[Number(document.issueDate.slice(5, 7)) - 1].count += 1; });
  const max = Math.max(1, ...monthly.map((item) => item.count));
  const monthLabels = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];
  const currentYearTotal = monthly.reduce((sum, item) => sum + item.count, 0);
  const dateLabel = new Date().toLocaleDateString('pt-BR', { day: '2-digit', month: 'long', year: 'numeric' });
  return `
    <div class="page-lead"><div><div class="eyebrow">RESUMO DO SISTEMA</div><p>Acompanhe empreiteiras, colaboradores e documentos em um só lugar.</p></div><span class="date-chip">◷ ${dateLabel}</span></div>
    <div class="metrics">
      ${metric('▤', 'green', 'Empreiteiras ativas', activeCompanies, `${inactiveCompanies} desligadas · ${ignoredCompanies} ignoradas${driveLabel}`, '<button type="button" class="metric-action" data-action="show-active-companies">Ver empreiteiras →</button>')}
      ${metric('♙', 'blue', 'Colaboradores ativos', driveConnected && !employeeDirectoryLoaded ? '…' : activeEmployees, `${driveConnected && !employeeDirectoryLoaded ? 'Carregando Drive…' : `${inactiveEmployees} desligados${driveLabel}`}`, '<button type="button" class="metric-action" data-action="show-active-employees">Ver colaboradores →</button>')}
      ${metric('!', 'red', 'Documentos que precisam de atenção', driveConnected && !driveValidityLoaded ? '…' : documentsNeedingAttention, driveConnected && !driveValidityLoaded ? 'Carregando validação do Drive…' : `Inválidos, vencidos ou sem arquivos${driveLabel}`, '<button type="button" class="metric-action" data-action="show-attention-employees">Ver colaboradores →</button>')}
      ${metric('◷', 'amber', 'Vencem em até 2 meses', driveConnected && !driveValidityLoaded ? '…' : expiring, driveConnected && !driveValidityLoaded ? 'Carregando validação do Drive…' : `Próximos do vencimento${driveLabel}`, '<button type="button" class="metric-action" data-action="show-expiring-employees">Ver colaboradores →</button>')}
    </div>
    <div class="dashboard-grid">
      <section class="surface chart-card">
        <div class="section-heading"><div><h2>Certificados emitidos</h2><p>Emissão por mês · ${year}</p></div><span class="chart-key"><i></i> Certificados</span></div>
        <div class="bar-chart">${monthly.map((item) => `<div class="bar-column"><div class="bar-track"><div class="bar-fill" style="height:${item.count ? Math.max(5, item.count / max * 100) : 3}%" title="${item.count} certificado(s)"></div></div><span>${monthLabels[item.month]}</span></div>`).join('')}</div>
        <div class="chart-footer"><span>Contagem pela data de emissão</span><strong>${currentYearTotal} no ano</strong></div>
      </section>
      <section class="surface validity-pie-card">
        <div class="section-heading"><div><h2>Validade dos documentos</h2><p>Documentação ativa · Banco de dados e Drive</p></div><button class="text-button" data-page="employees">Ver colaboradores →</button></div>
        ${driveConnected && !driveValidityLoaded ? '<p class="validity-pie-loading">Carregando validação do Drive…</p>' : `<div class="validity-pie-layout"><div class="validity-pie" role="img" aria-label="Distribuição de validade: ${documentValidityCounts.map((item) => `${item.value} ${item.label.toLocaleLowerCase('pt-BR')}`).join(', ')}">${validityPieSvg}</div><div class="validity-pie-legend">${documentValidityCounts.map((item) => `<div class="validity-pie-item"><i style="--validity-color:${item.color}"></i><span>${item.label}</span><strong>${item.value}</strong></div>`).join('')}</div></div>`}
      </section>
    </div>
    <div class="email-note"><span>✦</span><div><strong>Resumo semanal por e-mail</strong><small>Pré-configurado para segunda-feira às 8h, horário de Brasília. Neste protótipo, o envio é apenas demonstrativo; nenhuma mensagem será enviada.</small></div></div>`;
}

function renderValidityPieSvg(items, total) {
  const radius = 96;
  if (!total) return `<svg viewBox="0 0 200 200" aria-hidden="true"><circle cx="100" cy="100" r="${radius}" fill="#e8eee8" stroke="#fff" stroke-width="2"/><text class="validity-pie-label" x="100" y="105" text-anchor="middle">0%</text></svg>`;
  const nonzero = items.filter((item) => item.value > 0);
  if (nonzero.length === 1) {
    const item = nonzero[0];
    return `<svg viewBox="0 0 200 200" aria-hidden="true"><circle cx="100" cy="100" r="${radius}" fill="${item.color}" stroke="#fff" stroke-width="2"/><text class="validity-pie-label" x="100" y="105" text-anchor="middle">100%</text></svg>`;
  }
  let angle = -Math.PI / 2;
  const wedges = nonzero.map((item) => {
    const fraction = item.value / total;
    const nextAngle = angle + fraction * Math.PI * 2;
    const startX = 100 + radius * Math.cos(angle);
    const startY = 100 + radius * Math.sin(angle);
    const endX = 100 + radius * Math.cos(nextAngle);
    const endY = 100 + radius * Math.sin(nextAngle);
    const largeArc = fraction > 0.5 ? 1 : 0;
    const path = `<path d="M 100 100 L ${startX.toFixed(2)} ${startY.toFixed(2)} A ${radius} ${radius} 0 ${largeArc} 1 ${endX.toFixed(2)} ${endY.toFixed(2)} Z" fill="${item.color}" stroke="#fff" stroke-width="1.6"/>`;
    const percent = fraction * 100;
    let label = '';
    if (percent >= 5) {
      const middleAngle = angle + (nextAngle - angle) / 2;
      const labelRadius = radius * 0.59;
      const x = 100 + labelRadius * Math.cos(middleAngle);
      const y = 100 + labelRadius * Math.sin(middleAngle) + 4;
      label = `<text class="validity-pie-label" x="${x.toFixed(2)}" y="${y.toFixed(2)}" text-anchor="middle">${Math.round(percent)}%</text>`;
    }
    angle = nextAngle;
    return `${path}${label}`;
  }).join('');
  return `<svg viewBox="0 0 200 200" aria-hidden="true">${wedges}</svg>`;
}

function metric(icon, tint, label, value, sub, action = '') {
  return `<article class="surface metric">${action}<span class="metric-icon ${tint}">${icon}</span><span class="metric-label">${label}</span><strong class="metric-value">${value}</strong><small class="metric-sub">${sub}</small></article>`;
}

function driveScanDurations() {
  try {
    const values = JSON.parse(localStorage.getItem(DRIVE_SCAN_TIMES_KEY) || '[]');
    return Array.isArray(values) ? values.filter((value) => Number.isFinite(value) && value >= 0) : [];
  } catch { return []; }
}

function formatDriveDuration(milliseconds) {
  const seconds = Math.max(0, Math.floor(milliseconds / 1000));
  const minutes = Math.floor(seconds / 60);
  return `${String(minutes).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
}

function averageDriveScanDuration() {
  const durations = driveScanDurations();
  return durations.length ? durations.reduce((sum, value) => sum + value, 0) / durations.length : null;
}

function startDriveValidityTimer() {
  if (driveValidityTimer) clearInterval(driveValidityTimer);
  driveValidityTimer = setInterval(() => {
    if (!driveValidityProgress.startedAt || !['listing', 'validating'].includes(driveValidityProgress.phase)) return;
    driveValidityProgress.elapsedMs = Date.now() - driveValidityProgress.startedAt;
    refreshDriveValidityProgress();
  }, 1000);
}

function finishDriveValidityTimer(successful) {
  if (driveValidityTimer) clearInterval(driveValidityTimer);
  driveValidityTimer = null;
  if (!driveValidityProgress.startedAt) return;
  driveValidityProgress.elapsedMs = Date.now() - driveValidityProgress.startedAt;
  if (successful) {
    try {
      const durations = driveScanDurations();
      durations.push(driveValidityProgress.elapsedMs);
      localStorage.setItem(DRIVE_SCAN_TIMES_KEY, JSON.stringify(durations.slice(-20)));
    } catch { /* Keep displaying the current scan time if storage is unavailable. */ }
  }
}

function driveValidityProgressMarkup() {
  const progress = driveValidityProgress;
  if (!driveConnected || progress.phase === 'idle') return '';
  const elapsed = formatDriveDuration(progress.elapsedMs || 0);
  const average = averageDriveScanDuration();
  const timing = `<small class="drive-validation-timing">Tempo decorrido: ${elapsed} · Média das varreduras concluídas: ${average === null ? '—' : formatDriveDuration(average)}</small>`;
  if (progress.phase === 'listing') {
    return `<div class="drive-validation-progress is-indeterminate" role="status" aria-live="polite"><div class="drive-validation-copy"><strong>Preparando verificação do Drive</strong><span>Localizando pastas de colaboradores ativos e PJ…</span></div><div class="drive-validation-track"><i></i></div>${timing}</div>`;
  }
  if (progress.phase === 'validating') {
    const total = Math.max(1, progress.total);
    const percent = Math.min(100, Math.round(progress.completed / total * 100));
    return `<div class="drive-validation-progress" role="status" aria-live="polite"><div class="drive-validation-copy"><strong>Verificando ativos e PJ · ${percent}%</strong><span>${progress.completed} de ${progress.total} empreiteiras ativas${progress.currentCompany ? ` · última: ${escapeHtml(progress.currentCompany)}` : ''}</span></div><div class="drive-validation-track"><i style="width:${percent}%"></i></div>${timing}</div>`;
  }
  if (progress.phase === 'error') {
    return `<div class="drive-validation-progress has-errors" role="status" aria-live="polite"><div class="drive-validation-copy"><strong>Verificação interrompida</strong><span>${progress.errorCount ? `${progress.errorCount} falha(s) encontrada(s)` : 'Não foi possível consultar o Drive'}</span></div><div class="drive-validation-track"><i style="width:100%"></i></div>${timing}</div>`;
  }
  const message = progress.total
    ? `${progress.completed} de ${progress.total} empreiteiras ativas consultadas${progress.errorCount ? ` · ${progress.errorCount} falha(s)` : ''}`
    : 'Nenhum colaborador ativo ou PJ para verificar';
  return `<div class="drive-validation-progress is-complete${progress.errorCount ? ' has-errors' : ''}" role="status" aria-live="polite"><div class="drive-validation-copy"><strong>${progress.errorCount ? 'Verificação concluída com falhas' : 'Verificação concluída'}</strong><span>${message}</span></div><div class="drive-validation-track"><i style="width:100%"></i></div>${timing}</div>`;
}

function refreshDriveValidityProgress() {
  const host = document.querySelector('[data-drive-validation-progress]');
  if (host) host.innerHTML = driveValidityProgressMarkup();
  refreshManualSummaryButton();
}

function manualSummaryScanState() {
  if (!remoteDataLoaded) return { ready: false, message: 'Aguarde o carregamento dos documentos antes de enviar.' };
  if (!gmailConnected) return { ready: false, message: 'Conecte seu Gmail para enviar o resumo manual.' };
  if (!driveConnected) return { ready: true, message: 'A consulta aos documentos do sistema está concluída.' };
  if (driveEmployeeDirectory.error || driveValidityProgress.phase === 'error') {
    return { ready: false, message: 'A varredura do Drive falhou; o resumo fica bloqueado até ela ser concluída.' };
  }
  if (driveRevalidatingCompanies.size || driveEmployeeDirectory.loading || driveEmployeeDirectory.validityLoading
    || !driveEmployeeDirectory.loaded || !driveEmployeeDirectory.validityLoaded
    || driveValidityProgress.phase !== 'complete') {
    return { ready: false, message: 'Aguarde a varredura dos colaboradores ativos e PJ terminar.' };
  }
  if (driveValidityProgress.errorCount) return { ready: false, message: 'A varredura terminou com falhas; o resumo fica bloqueado até uma consulta completa.' };
  const eligibleEmployees = driveEmployeeDirectory.employees.filter((employee) => !employee.ignored && (employee.status === 'active' || employee.status === 'pj'));
  if (eligibleEmployees.some((employee) => !driveEmployeeDirectory.validityByEmployee[employee.directoryKey]?.complete)) {
    return { ready: false, message: 'Há pastas de colaboradores sem validação completa; conclua a varredura antes de enviar.' };
  }
  return { ready: true, message: 'Varredura concluída. O resumo usará os destinatários e opções salvos.' };
}

function scannedDriveDocumentsForSummary(daysBefore = Number(data.notifications.daysBefore) || 60) {
  if (!driveConnected) return [];
  const today = todayISO();
  const upperBound = addDays(today, Number(daysBefore) || 60);
  return driveEmployeeDirectory.employees
    .filter((employee) => !employee.ignored && (employee.status === 'active' || employee.status === 'pj'))
    .flatMap((employee) => (driveEmployeeDirectory.validityByEmployee[employee.directoryKey]?.expiringDocuments || [])
      .filter((document) => document.expiresOn >= today && document.expiresOn <= upperBound)
      .map((document) => ({
        company: employee.companyName || 'Empreiteira',
        work: employee.workName || 'Obra',
        employee: employee.name || 'Colaborador',
        document: document.document || 'Documento',
        expiresOn: document.expiresOn,
      })));
}

function refreshManualSummaryButton() {
  const button = document.querySelector('[data-action="send-gmail-summary"]');
  const note = document.querySelector('[data-summary-scan-status]');
  if (!button) return;
  const state = manualSummaryScanState();
  button.disabled = !state.ready || button.dataset.sending === 'true';
  if (note) note.textContent = state.message;
}

function renderCompanies() {
  const allCompanies = companiesForTable();
  const activeCount = allCompanies.filter((company) => !companyIgnored(company) && companyListStatus(company) === 'active').length;
  const inactiveCount = allCompanies.filter((company) => !companyIgnored(company) && companyListStatus(company) === 'inactive').length;
  const ignoredCount = allCompanies.filter(companyIgnored).length;
  const filtered = allCompanies.filter((company) => (!companyFilters.status || companyFilterStatus(company) === companyFilters.status)
    && company.name.toLocaleLowerCase('pt-BR').includes(companyFilters.search.toLocaleLowerCase('pt-BR')))
    .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
  return `
    <div class="page-lead"><div><p>Cadastros internos e pastas ativas ou encerradas do Drive aparecem juntos. Clique em “Ver pasta” para consultar os arquivos da empreiteira.</p>${driveContractorFoldersError ? `<small class="settings-note">Não foi possível carregar as pastas do caminho informado no Drive: ${escapeHtml(driveContractorFoldersError)}</small>` : ''}</div><div class="drive-validation-progress-host" data-drive-validation-progress>${driveValidityProgressMarkup()}</div>${canManageRecords ? '<button class="button button-primary" data-action="toggle-company-form">＋ Nova empreiteira</button>' : ''}</div>
    ${showCompanyForm && canManageRecords ? `<form class="inline-form surface" data-form="company"><label class="field">Nome da empreiteira<input name="name" required placeholder="Razão social ou nome" autofocus></label><label class="field">CNPJ <small>opcional</small><input name="cnpj" placeholder="00.000.000/0000-00"></label><button class="button button-primary">Salvar empreiteira</button></form>` : ''}
    <div class="toolbar surface"><label class="search"><span>⌕</span><input data-filter="company-search" value="${escapeHtml(companyFilters.search)}" placeholder="Buscar empreiteira…"></label><span class="results-count">${filtered.length} empreiteiras</span></div>
    <div class="section-tabs company-status-tabs" role="group" aria-label="Filtrar empreiteiras por situação"><button type="button" class="${companyFilters.status === 'active' ? 'active' : ''}" data-action="company-status-filter" data-value="active" aria-pressed="${companyFilters.status === 'active'}">Ligadas (${activeCount})</button><button type="button" class="${companyFilters.status === 'inactive' ? 'active' : ''}" data-action="company-status-filter" data-value="inactive" aria-pressed="${companyFilters.status === 'inactive'}">Desligadas (${inactiveCount})</button><button type="button" class="${companyFilters.status === 'ignored' ? 'active' : ''}" data-action="company-status-filter" data-value="ignored" aria-pressed="${companyFilters.status === 'ignored'}">Ignoradas (${ignoredCount})</button></div>
    <div class="surface table-wrap"><table><thead><tr><th>EMPREITEIRA</th><th>CNPJ</th><th>COLABORADORES</th><th>SITUAÇÃO</th><th>PASTA DRIVE</th><th>VALIDADE · FUNCIONÁRIOS ATIVOS</th><th>PRÉVIA</th></tr></thead><tbody>
      ${filtered.map((company) => {
        const rowAction = company.driveOnly ? 'open-drive-company' : 'view-company';
        const rowId = company.driveOnly ? company.driveFolderId : company.id;
        const author = company.driveOnly ? 'Pasta sincronizada do Drive · somente consulta' : creatorText(company.createdByName);
        const driveButton = company.driveFolderId
          ? `<div class="access-options"><button class="row-access-button quick" data-action="open-drive-company" data-id="${escapeHtml(company.driveFolderId)}" data-value="${escapeHtml(company.driveFolderName || company.name)}" data-parent-id="${escapeHtml(company.driveParentFolderId || '')}" data-archive="${company.driveArchive ? 'true' : 'false'}">Ver pasta</button>${driveFolderLink(company.driveFolderId, 'Abrir no Drive', 'row-access-button full')}</div>`
          : '<span class="settings-note">Sem pasta vinculada</span>';
        const rowStatus = companyListStatus(company);
        const rowStatusLabel = companyIgnored(company) ? 'Ignorada' : statusText(rowStatus);
        const validity = contractorDriveValidityView(company);
        const workers = driveContractorWorkerCount(company, validity);
        return `<tr class="click-row" data-action="${rowAction}" data-id="${escapeHtml(rowId)}" data-value="${escapeHtml(company.name)}" data-parent-id="${escapeHtml(company.driveParentFolderId || '')}" data-archive="${company.driveArchive ? 'true' : 'false'}"><td><span class="company-avatar">${initials(company.name)}</span><strong>${escapeHtml(company.name)}</strong><small class="record-author">${author}</small></td><td>${escapeHtml(company.cnpj || '—')}</td><td ${company.driveFolderId ? `data-drive-workers-for="${escapeHtml(company.driveFolderId)}"` : ''}>${workers}</td><td><span class="pill ${companyIgnored(company) ? 'inactive' : rowStatus}">${rowStatusLabel}</span></td><td>${driveButton}</td><td data-drive-validity-for="${escapeHtml(company.driveFolderId || '')}"><div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap"><span class="pill ${validity.className}">${validity.label}</span>${renderDriveRevalidateButton(company)}</div><small class="record-author">${escapeHtml(validity.detail)}</small></td><td>${company.driveOnly ? `<button class="quick-view-button" data-action="quick-drive-company" data-id="${escapeHtml(company.driveFolderId)}" aria-label="Prévia rápida de ${escapeHtml(company.name)}" title="Prévia rápida">◫</button>` : `<button class="quick-view-button" data-action="quick-company" data-id="${escapeHtml(company.id)}" aria-label="Prévia rápida de ${escapeHtml(company.name)}" title="Prévia rápida">◫</button>`}</td></tr>`;
      }).join('') || `<tr><td colspan="7"><div class="no-data"><strong>Nenhuma empreiteira encontrada</strong><small>Ajuste a busca ou cadastre uma nova.</small></div></td></tr>`}
    </tbody></table></div>`;
}

function renderDriveRevalidateButton(company) {
  if (!company?.driveFolderId) return '';
  const folderId = company.driveFolderId;
  const revalidating = driveRevalidatingCompanies.has(folderId);
  const unavailable = !driveConnected || companyIgnored(company) || companyListStatus(company) === 'inactive'
    || !driveEmployeeDirectory.loaded || driveEmployeeDirectory.loading || driveEmployeeDirectory.validityLoading;
  const label = revalidating ? 'Atualizando…' : '↻ Revalidar';
  return `<button type="button" class="row-access-button revalidate-company-button" data-action="revalidate-drive-company" data-id="${escapeHtml(folderId)}" ${unavailable || revalidating ? 'disabled' : ''}>${label}</button>`;
}

function matchesEmployeeStatus(status) {
  if (!employeeFilters.status) return true;
  if (employeeFilters.status === 'active-pj') return status === 'active' || status === 'pj';
  return status === employeeFilters.status;
}

function renderEmployees() {
  const manualEmployees = data.employees.filter((employee) => {
    const search = employeeFilters.search.toLocaleLowerCase('pt-BR');
    const matchSearch = !search || employee.fullName.toLocaleLowerCase('pt-BR').includes(search)
      || companyName(employee.companyId).toLocaleLowerCase('pt-BR').includes(search);
    const counts = employeeCounts(employee);
    const matchState = !employeeFilters.documentState
      || (employeeFilters.documentState === 'expired' && counts.expired > 0)
      || (employeeFilters.documentState === 'expiring' && counts.expiring > 0)
      || (employeeFilters.documentState === 'missing' && counts.total === 0);
    return matchSearch && matchesEmployeeStatus(employee.status)
      && (!employeeFilters.companyId || employee.companyId === employeeFilters.companyId) && matchState
      && matchesEmployeeValidityFilter(employee);
  }).sort((a, b) => a.fullName.localeCompare(b.fullName, 'pt-BR'));
  const driveEmployees = driveEmployeeDirectory.employees.filter((employee) => {
    const search = employeeFilters.search.toLocaleLowerCase('pt-BR');
    const matchSearch = !search || employee.name.toLocaleLowerCase('pt-BR').includes(search)
      || employee.companyName.toLocaleLowerCase('pt-BR').includes(search);
    const matchCompany = !employeeFilters.companyId || employee.companyId === employeeFilters.companyId;
    const validity = driveEmployeeDirectory.validityByEmployee[employee.directoryKey];
    const matchDocs = !employeeFilters.documentState
      || (Boolean(validity) && employeeFilters.documentState === 'expired' && Number(validity.expired) > 0)
      || (Boolean(validity) && employeeFilters.documentState === 'expiring' && Number(validity.expiring) > 0)
      || (Boolean(validity) && employeeFilters.documentState === 'missing' && Number(validity.files) === 0);
    return matchSearch && matchCompany && matchesEmployeeStatus(employee.status) && matchDocs
      && matchesEmployeeValidityFilter(employee, true);
  }).sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
  const filtered = [
    ...manualEmployees.map((employee) => ({ ...employee, source: 'internal' })),
    ...driveEmployees.map((employee) => ({ ...employee, fullName: employee.name, source: 'drive' })),
  ].sort((a, b) => a.fullName.localeCompare(b.fullName, 'pt-BR'));
  const totalPages = Math.max(1, Math.ceil(filtered.length / EMPLOYEE_PAGE_SIZE));
  employeePage = Math.min(employeePage, totalPages);
  const pageEmployees = filtered.slice((employeePage - 1) * EMPLOYEE_PAGE_SIZE, employeePage * EMPLOYEE_PAGE_SIZE);
  const firstVisibleEmployee = filtered.length ? (employeePage - 1) * EMPLOYEE_PAGE_SIZE + 1 : 0;
  const lastVisibleEmployee = Math.min(employeePage * EMPLOYEE_PAGE_SIZE, filtered.length);
  const paginationControls = filtered.length > EMPLOYEE_PAGE_SIZE
    ? `<nav class="employee-pagination" aria-label="Paginação de colaboradores"><span>Mostrando ${firstVisibleEmployee}–${lastVisibleEmployee} de ${filtered.length} colaboradores</span><div class="employee-pagination-controls"><button type="button" class="button button-light" data-action="employee-page" data-value="${employeePage - 1}" ${employeePage <= 1 ? 'disabled' : ''}>Anterior</button><span>Página ${employeePage} de ${totalPages}</span><button type="button" class="button button-light" data-action="employee-page" data-value="${employeePage + 1}" ${employeePage >= totalPages ? 'disabled' : ''}>Próxima</button></div></nav>`
    : '';
  const loadingNotice = driveEmployeeDirectory.loading || (!driveEmployeeDirectory.loaded && driveConnected) ? '<p class="settings-note">Carregando colaboradores das pastas configuradas no Drive…</p>' : '';
  const errorNotice = driveEmployeeDirectory.error ? `<p class="settings-note">Não foi possível carregar os colaboradores do Drive: ${escapeHtml(driveEmployeeDirectory.error)}</p>` : '';
  const rootErrorsNotice = driveEmployeeDirectory.errors.length ? `<p class="settings-note">${driveEmployeeDirectory.errors.length} pasta(s) configurada(s) não puderam ser lidas. Verifique o acesso ou a seleção dessas pastas.</p>` : '';
  const validityNotice = driveEmployeeDirectory.validityLoading ? '<p class="settings-note">Verificando a validade da documentação dos colaboradores do Drive…</p>' : driveEmployeeDirectory.validityErrors.length ? `<p class="settings-note">Não foi possível validar ${driveEmployeeDirectory.validityErrors.length} pasta(s) de funcionários do Drive.</p>` : '';
  const filterNotice = employeeFilters.documentState ? '<p class="settings-note">O filtro considera documentos cadastrados e a documentação verificada no Drive.</p>' : '';
  return `
    <div class="page-lead"><div><p>Cadastros internos e colaboradores das pastas configuradas no Drive. Itens do Drive são somente para consulta.</p></div>${canManageRecords ? '<button class="button button-primary" data-action="toggle-employee-form">＋ Novo colaborador</button>' : ''}</div>
    ${showEmployeeForm && canManageRecords ? renderEmployeeForm() : ''}
    ${loadingNotice}${errorNotice}${rootErrorsNotice}${validityNotice}${filterNotice}
    <div class="toolbar surface"><label class="search"><span>⌕</span><input data-filter="employee-search" value="${escapeHtml(employeeFilters.search)}" placeholder="Nome ou empreiteira…"></label><label class="toolbar-filter"><span>Empreiteiras</span><select data-filter="employee-company"><option value="">Todas as empreiteiras</option>${companiesForTable().map((company) => `<option value="${company.id}" ${employeeFilters.companyId === company.id ? 'selected' : ''}>${escapeHtml(company.name)}</option>`).join('')}</select></label><label class="toolbar-filter"><span>Situação</span><select data-filter="employee-status"><option value="">Ativos, desligados e PJ</option><option value="active-pj" ${employeeFilters.status === 'active-pj' ? 'selected' : ''}>Ativos e PJ</option><option value="active" ${employeeFilters.status === 'active' ? 'selected' : ''}>Ativos</option><option value="inactive" ${employeeFilters.status === 'inactive' ? 'selected' : ''}>Desligados</option><option value="pj" ${employeeFilters.status === 'pj' ? 'selected' : ''}>PJ</option></select></label><label class="toolbar-filter"><span>Documentos</span><select data-filter="employee-docs"><option value="">Todos os documentos</option><option value="expired" ${employeeFilters.documentState === 'expired' ? 'selected' : ''}>Com documento vencido</option><option value="expiring" ${employeeFilters.documentState === 'expiring' ? 'selected' : ''}>Perto do vencimento</option><option value="missing" ${employeeFilters.documentState === 'missing' ? 'selected' : ''}>Sem documentos</option></select></label><label class="toolbar-filter"><span>Validação</span><select data-filter="employee-validity"><option value="" ${!employeeFilters.validity ? 'selected' : ''}>Todas as documentações</option><option value="valid" ${employeeFilters.validity === 'valid' ? 'selected' : ''}>Documentações válidas</option><option value="attention" ${employeeFilters.validity === 'attention' ? 'selected' : ''}>Precisam de atenção</option></select></label><span class="results-count">${filtered.length} colaboradores</span></div>
    ${paginationControls}
    <div class="surface table-wrap"><table><thead><tr><th>COLABORADOR</th><th>EMPREITEIRA</th><th>ATUAÇÃO</th><th>DOCUMENTOS</th><th>VALIDAÇÃO</th><th>SITUAÇÃO</th><th>ACESSO</th></tr></thead><tbody>
      ${pageEmployees.map((employee) => {
        if (employee.source === 'drive') {
          const validity = driveEmployeeValidity(employee);
          const employeeStatusLabel = employee.status === 'active' ? 'Ativo' : employee.status === 'pj' ? 'PJ' : 'Desligado';
          return `<tr class="click-row" data-action="open-drive-directory-employee" data-key="${escapeHtml(employee.directoryKey)}" tabindex="0" aria-label="Abrir ficha de ${escapeHtml(employee.fullName)}"><td><span class="avatar person-avatar">${initials(employee.fullName)}</span><strong>${escapeHtml(employee.fullName)}</strong><small class="record-author">Pasta do Drive · somente consulta</small></td><td>${escapeHtml(employee.companyName)}</td><td>${escapeHtml(employee.workName || `Obra ${employee.workIndex}`)}</td><td><span class="doc-count">Drive</span></td><td><span class="employee-validity-badges"><span class="pill ${validity.className}" title="${escapeHtml(validity.detail)}">${validity.label}</span>${validity.invalidCount ? `<span class="pill expired" title="${validity.invalidCount} documento(s) mais recente(s) inválido(s)">${validity.invalidCount}</span>` : ''}</span></td><td><span class="pill ${employee.status === 'pj' ? 'pj' : employee.status}">${employeeStatusLabel}</span></td><td><div class="access-options"><button class="row-access-button quick" data-action="quick-drive-directory-employee" data-key="${escapeHtml(employee.directoryKey)}">Acesso rápido</button><button class="row-access-button full" data-action="open-drive-directory-employee" data-key="${escapeHtml(employee.directoryKey)}">Acesso completo</button></div></td></tr>`;
        }
        const counts = employeeCounts(employee);
        const validity = internalEmployeeValidity(employee);
        return `<tr class="click-row" data-action="view-employee" data-id="${employee.id}" tabindex="0" aria-label="Abrir ficha de ${escapeHtml(employee.fullName)}"><td><span class="avatar person-avatar">${initials(employee.fullName)}</span><strong>${escapeHtml(employee.fullName)}</strong><small class="record-author">${creatorText(employee.createdByName)}</small></td><td>${escapeHtml(companyName(employee.companyId))}</td><td>${escapeHtml(employee.jobTitle || '—')}</td><td><span class="doc-count">${counts.total} docs</span>${counts.expired ? `<span class="tiny-alert">${counts.expired} vencido(s)</span>` : ''}</td><td><span class="pill ${validity.className}" title="${escapeHtml(validity.detail)}">${validity.label}</span></td><td><span class="pill ${employee.status}">${employee.status === 'active' ? 'Ativo' : 'Desligado'}</span></td><td><div class="access-options"><button class="row-access-button quick" data-action="quick-employee" data-id="${employee.id}">Acesso rápido</button><button class="row-access-button full" data-action="view-employee" data-id="${employee.id}">Acesso completo</button></div></td></tr>`;
      }).join('') || `<tr><td colspan="7"><div class="no-data"><strong>Nenhum colaborador encontrado</strong><small>Ajuste os filtros ou cadastre um colaborador.</small></div></td></tr>`}
    </tbody></table></div>
    ${paginationControls}`;
}

function renderEmployeeForm(contractorId = '') {
  const selectedCompany = contractorId ? companyById(contractorId) : null;
  const companyField = selectedCompany
    ? `<input type="hidden" name="companyId" value="${selectedCompany.id}"><label class="field">Empreiteira<input value="${escapeHtml(selectedCompany.name)}" disabled></label>`
    : `<label class="field">Empreiteira<select name="companyId" required><option value="">Selecione…</option>${data.companies.filter((company) => company.status === 'active').map((company) => `<option value="${company.id}">${escapeHtml(company.name)}</option>`).join('')}</select></label>`;
  return `<form class="inline-form surface" data-form="employee"><label class="field">Nome completo<input name="fullName" required placeholder="Nome do colaborador" autofocus></label><label class="field">Atuação na obra<input name="jobTitle" placeholder="Função"></label><label class="field">Data de nascimento<input name="birthDate" type="date"></label>${companyField}<button class="button button-primary">Salvar colaborador</button>${selectedCompany ? '<button class="button button-light" type="button" data-action="toggle-company-employee-form">Cancelar</button>' : ''}</form>`;
}

function renderIgnoreCompanySwitch(ignored, kind, id, folderId = '') {
  return `<label class="ignore-company-control"><span class="ignore-company-caption"><strong>Ignorar empreiteira</strong><small>${ignored ? 'Sim' : 'Não'}</small></span><input type="checkbox" data-ignore-company data-kind="${kind}" data-id="${escapeHtml(id)}" data-folder-id="${escapeHtml(folderId)}" data-previous="${Boolean(ignored)}" ${ignored ? 'checked' : ''}><span class="ignore-company-switch" aria-hidden="true"></span></label>`;
}

function renderIgnoreWorkSwitch(ignored) {
  return `<label class="ignore-company-control"><span class="ignore-company-caption"><strong>Ignorar obra</strong><small>${ignored ? 'Sim' : 'Não'}</small></span><input type="checkbox" data-ignore-work data-previous="${Boolean(ignored)}" ${ignored ? 'checked' : ''}><span class="ignore-company-switch" aria-hidden="true"></span></label>`;
}

function renderCompanyPage(company) {
  if (!company) return '<div class="surface no-data"><strong>Empreiteira não encontrada</strong><button class="button button-light" data-action="back-to-record-list">← Voltar para empreiteiras</button></div>';
  const employees = data.employees.filter((employee) => employee.companyId === company.id && employee.status === companyTab)
    .sort((a, b) => a.fullName.localeCompare(b.fullName, 'pt-BR'));
  const activeCount = data.employees.filter((employee) => employee.companyId === company.id && employee.status === 'active').length;
  const inactiveCount = data.employees.filter((employee) => employee.companyId === company.id && employee.status === 'inactive').length;
  const documentCount = data.documents.filter((document) => employeeById(document.employeeId)?.companyId === company.id).length;
  return `<div class="record-page">
    <div class="record-toolbar"><button class="button button-light" data-action="back-to-record-list">← Voltar para empreiteiras</button><button class="button button-light" data-action="quick-company" data-id="${company.id}">◫ Prévia rápida</button>${company.driveFolderId ? `${renderDriveRevalidateButton(company)}${driveFolderLink(company.driveFolderId, '↗ Abrir no Drive', 'button button-light')}` : ''}${isAdmin ? `<button class="button button-danger" data-action="delete-company" data-id="${company.id}">Excluir empreiteira</button>` : ''}</div>
    <section class="surface record-hero"><span class="company-avatar record-avatar">${initials(company.name)}</span><div class="record-identity"><span class="eyebrow">EMPREITEIRA</span><h2>${escapeHtml(company.name)}</h2><p>CNPJ ${escapeHtml(company.cnpj || 'não informado')} · ${documentCount} documentos cadastrados</p><small class="record-author">${creatorText(company.createdByName)}</small><span class="pill ${company.status}">${statusText(company.status)}</span></div>${canManageRecords ? `<button class="button ${company.status === 'active' ? 'button-danger' : 'button-primary'}" data-action="toggle-company-status" data-id="${company.id}">${company.status === 'active' ? 'Desligar empreiteira' : 'Reativar empreiteira'}</button>` : ''}</section>
    ${canManageRecords ? `<section class="surface record-section ignore-company-section"><div><h2>Ignorar empreiteira</h2><p>Quando ativado, esta empreiteira fica na aba “Ignoradas” e não entra na verificação de documentação.</p></div>${renderIgnoreCompanySwitch(company.ignored, company.driveFolderId ? 'drive' : 'internal', company.id, company.driveFolderId)}</section>` : ''}
    <div class="record-stat-grid"><article class="surface record-stat"><span>COLABORADORES ATIVOS</span><strong>${activeCount}</strong></article><article class="surface record-stat"><span>COLABORADORES DESLIGADOS</span><strong>${inactiveCount}</strong></article><article class="surface record-stat"><span>DOCUMENTOS ARQUIVADOS</span><strong>${documentCount}</strong></article></div>
    <section class="surface record-section"><div class="section-heading"><div><h2>Colaboradores</h2><p>Escolha entre acesso rápido ou ficha completa para cada pessoa.</p></div><div class="section-heading-actions">${canManageRecords && company.status === 'active' ? '<button class="button button-primary" type="button" data-action="toggle-company-employee-form">＋ Novo colaborador</button>' : ''}${company.driveFolderId ? `<button class="button button-light" data-action="open-drive-company" data-id="${escapeHtml(company.driveFolderId)}" data-value="${escapeHtml(company.driveFolderName || company.name)}" data-parent-id="${escapeHtml(company.driveParentFolderId || '')}" data-archive="${company.driveArchive ? 'true' : 'false'}">↗ Pasta no Drive</button>` : isAdmin ? '<button class="button button-light" data-action="drive-info">↗ Consultar Drive</button>' : ''}</div></div>
      ${showCompanyEmployeeForm && canManageRecords && company.status === 'active' ? renderEmployeeForm(company.id) : ''}
      <div class="section-tabs"><button class="${companyTab === 'active' ? 'active' : ''}" data-action="company-tab" data-value="active">Ativos (${activeCount})</button><button class="${companyTab === 'inactive' ? 'active' : ''}" data-action="company-tab" data-value="inactive">Desligados (${inactiveCount})</button></div>
      <div class="record-people">${employees.map((employee) => {
        const counts = employeeCounts(employee);
        return `<div class="record-person"><div class="record-person-main"><span class="avatar">${initials(employee.fullName)}</span><span class="record-person-copy"><strong>${escapeHtml(employee.fullName)}</strong><small>${escapeHtml(employee.jobTitle || 'Atuação não informada')} · ${counts.total} documentos${counts.expired ? ` · ${counts.expired} vencido(s)` : ''}</small><small class="record-author">${creatorText(employee.createdByName)}</small></span><span class="pill ${employee.status}">${employee.status === 'active' ? 'Ativo' : 'Desligado'}</span></div><div class="access-options"><button class="row-access-button quick" data-action="quick-employee" data-id="${employee.id}">Acesso rápido</button><button class="row-access-button full" data-action="view-employee" data-id="${employee.id}">Acesso completo</button></div></div>`;
      }).join('') || `<div class="no-data"><strong>Nenhum colaborador ${companyTab === 'active' ? 'ativo' : 'desligado'} nesta empreiteira</strong></div>`}</div>
    </section>
    <p class="hint record-hint">Ao desligar a empreiteira, todos os colaboradores ativos também são desligados. O histórico e os documentos permanecem disponíveis.</p>
  </div>`;
}

function driveEmployeeRootValidity(work, employeeStatus, disabledCompany = false) {
  if (disabledCompany === 'ignored') return { label: 'Ignorado', className: 'inactive', detail: 'Empreiteira excluída da verificação pelo administrador', employees: 0, valid: 0, invalid: 0, noDate: 0, expiring: 0, files: 0 };
  if (employeeStatus === 'inactive' || disabledCompany) {
    const detail = disabledCompany ? 'Empreiteira encerrada; análise de documentos ignorada' : 'Colaboradores desligados; análise de documentos ignorada';
    return { label: 'Desligado', className: 'inactive', detail, employees: 0, valid: 0, invalid: 0, noDate: 0, expiring: 0, files: 0 };
  }
  const folderId = work?.[`${employeeStatus}FolderId`];
  if (work?.[`${employeeStatus}FolderState`] === 'not-found') {
    return { label: 'Inválido', className: 'expired', detail: 'A pasta foi marcada como não existente/encontrada', employees: 0, valid: 0, invalid: 1, noDate: 0, expiring: 0, files: 0 };
  }
  if (!folderId) return { label: 'Não configurado', className: 'inactive', detail: 'Pasta não selecionada', employees: 0, valid: 0, invalid: 0, noDate: 0, expiring: 0, files: 0 };
  if (!driveConnected) return { label: 'Drive desconectado', className: 'inactive', detail: 'Conecte o Drive para consultar a validade', employees: 0, valid: 0, invalid: 0, noDate: 0, expiring: 0, files: 0 };
  const rootError = driveEmployeeDirectory.errors.some((error) => error.employeeRootFolderId === folderId);
  const validityError = driveEmployeeDirectory.validityErrors.some((error) => error.employeeRootFolderId === folderId);
  if (!driveEmployeeDirectory.loaded || driveEmployeeDirectory.loading || !driveEmployeeDirectory.validityLoaded || driveEmployeeDirectory.validityLoading) {
    return { label: 'Verificando…', className: 'inactive', detail: 'Analisando as documentações desta pasta', employees: 0, valid: 0, invalid: 0, noDate: 0, expiring: 0, files: 0 };
  }
  if (rootError || validityError) return { label: 'Verificação parcial', className: 'expiring', detail: 'Não foi possível consultar todas as pastas desta categoria', employees: 0, valid: 0, invalid: 0, noDate: 0, expiring: 0, files: 0 };

  const employees = driveEmployeeDirectory.employees.filter((employee) => employee.employeeRootFolderId === folderId);
  if (!employees.length) return { label: 'Sem funcionários', className: 'inactive', detail: 'Nenhuma pasta de colaborador encontrada', employees: 0, valid: 0, invalid: 0, noDate: 0, expiring: 0, files: 0 };
  const totals = employees.reduce((result, employee) => {
    const status = driveEmployeeDirectory.validityByEmployee[employee.directoryKey];
    if (!status) result.incomplete += 1;
    else {
      result.valid += Number(status.valid) || 0;
      result.invalid += Number(status.invalid) || 0;
      result.noDate += Number(status.noDate) || 0;
      result.expiring += Number(status.expiring) || 0;
      result.files += Number(status.files) || 0;
      result.ignoredFolders += Number(status.ignoredFolders) || 0;
      if (!status.complete) result.incomplete += 1;
    }
    return result;
  }, { valid: 0, invalid: 0, noDate: 0, expiring: 0, files: 0, ignoredFolders: 0, incomplete: 0 });
  const detail = `${totals.valid} válido(s) · ${totals.invalid} inválido(s) · ${totals.noDate} sem data · ${employees.length} colaborador(es)`;
  if (totals.invalid) return { ...totals, employees: employees.length, label: 'Inválido', className: 'expired', detail };
  if (totals.noDate) return { ...totals, employees: employees.length, label: 'Revisar', className: 'expiring', detail };
  if (totals.incomplete) return { ...totals, employees: employees.length, label: 'Verificação parcial', className: 'expiring', detail };
  if (totals.expiring) return { ...totals, employees: employees.length, label: 'A vencer', className: 'expiring', detail };
  if (!totals.files && totals.ignoredFolders) return { ...totals, employees: employees.length, label: 'Ignorado', className: 'inactive', detail };
  if (!totals.files) return { ...totals, employees: employees.length, label: 'Sem documentos', className: 'expired', detail };
  return { ...totals, employees: employees.length, label: 'Tudo válido', className: 'valid', detail };
}

function driveWorkValidity(work, statuses) {
  if (driveCompanyView.ignored) return { label: 'Ignorada', className: 'inactive', detail: 'Empreiteira excluída da verificação pelo administrador' };
  if (driveCompanyView.archived) return { label: 'Desligado', className: 'inactive', detail: 'Empreiteira encerrada; análise de documentos ignorada' };
  const scanStatuses = statuses.filter((status) => status === 'active' || status === 'pj');
  const configured = scanStatuses.map((status) => driveEmployeeRootValidity(work, status));
  const markedNotFound = configured.some((status) => status.invalid && status.label === 'Inválido' && status.employees === 0 && status.files === 0);
  const selected = scanStatuses.filter((status) => work?.[`${status}FolderId`]).map((status) => driveEmployeeRootValidity(work, status));
  if (markedNotFound) return { label: 'Inválido', className: 'expired', detail: 'Uma ou mais pastas de funcionários não existem ou não foram encontradas' };
  if (!selected.length) return work?.inactiveFolderId || work?.inactiveFolderState === 'not-found'
    ? { label: 'Desligado', className: 'inactive', detail: 'Somente a pasta de colaboradores desligados está configurada; análise ignorada' }
    : { label: 'Não configurado', className: 'inactive', detail: 'Nenhuma pasta de funcionários ativos ou PJ selecionada' };
  const totals = selected.reduce((result, status) => {
    result.valid += Number(status.valid) || 0;
    result.invalid += Number(status.invalid) || 0;
    result.noDate += Number(status.noDate) || 0;
    result.expiring += Number(status.expiring) || 0;
    result.employees += Number(status.employees) || 0;
    if (status.label === 'Ignorado') result.ignored = true;
    if (status.label === 'Verificação parcial' || status.label === 'Verificando…' || status.label === 'Drive desconectado') result.incomplete = true;
    if (status.label === 'Sem documentos') result.empty = true;
    return result;
  }, { valid: 0, invalid: 0, noDate: 0, expiring: 0, employees: 0, incomplete: false, empty: false, ignored: false });
  const detail = `${totals.valid} válido(s) · ${totals.invalid} inválido(s) · ${totals.noDate} sem data · ${totals.employees} colaborador(es)`;
  if (totals.invalid || totals.empty) return { label: 'Inválido', className: 'expired', detail };
  if (totals.noDate) return { label: 'Revisar', className: 'expiring', detail };
  if (totals.incomplete) return { label: 'Verificação parcial', className: 'expiring', detail };
  if (totals.expiring) return { label: 'A vencer', className: 'expiring', detail };
  if (totals.ignored && !totals.files) return { label: 'Ignorado', className: 'inactive', detail };
  if (!totals.employees) return { label: 'Sem funcionários', className: 'inactive', detail };
  return { label: 'Tudo válido', className: 'valid', detail };
}

function renderDriveValidityPill(summary) {
  return `<span class="pill ${summary.className}" title="${escapeHtml(summary.detail)}">${escapeHtml(summary.label)}</span>`;
}

function renderDriveCompanyPage() {
  if (driveCompanyView.driveEmployee) return renderDriveEmployeePage();
  const driveCompany = companiesForTable().find((company) => company.driveFolderId === driveCompanyView.companyFolderId);
  const needsFolderChoice = !driveCompanyView.viewingAssignmentType;
  const workCount = Math.max(1, Number(driveCompanyView.assignments.workCount) || 1);
  const showWorkSelection = workCount > 1 && needsFolderChoice;
  const folders = (driveCompanyView.entries || []).filter((entry) => entry.mimeType === 'application/vnd.google-apps.folder');
  const files = (driveCompanyView.entries || []).filter((entry) => entry.mimeType !== 'application/vnd.google-apps.folder');
  const employeeFolderView = Boolean(driveCompanyView.employeeListFolderId && driveCompanyView.folderId === driveCompanyView.employeeListFolderId);
  const selectedWork = driveCompanyView.assignments.workFolders?.find((work) => Number(work.index) === Number(driveCompanyView.viewingWorkIndex));
  const employeeFolderTypes = [['active', 'Funcionários ativos'], ['inactive', 'Funcionários desligados'], ['pj', 'PJ']];
  const employeeCountsByStatus = Object.fromEntries(employeeFolderTypes.map(([status]) => {
    const rootId = selectedWork?.[`${status}FolderId`];
    if (!rootId) return [status, 0];
    if (rootId === driveCompanyView.employeeListFolderId) return [status, folders.length];
    if (!driveEmployeeDirectory.loaded) return [status, null];
    return [status, driveEmployeeDirectory.employees.filter((employee) => employee.employeeRootFolderId === rootId).length];
  }));
  const activeEmployeeFolderId = selectedWork?.activeFolderId || '';
  const inactiveEmployeeFolderId = selectedWork?.inactiveFolderId || '';
  const path = [...driveCompanyView.folderTrail.map((item) => item.name), driveCompanyView.folderName].filter(Boolean).join(' / ');
  const workCards = Array.from({ length: Number(driveCompanyView.assignments.workCount) || 1 }, (_, offset) => {
    const index = offset + 1;
    const work = driveCompanyView.assignments.workFolders?.find((item) => Number(item.index) === index);
    const workValidity = driveCompanyView.assignmentsLoading
      ? { label: 'Verificando…', className: 'inactive', detail: 'Carregando as pastas da obra' }
      : driveWorkValidity(work, employeeFolderTypes.map(([status]) => status));
    return `<article class="drive-assignment-item"><div class="drive-work-title"><span>OBRA ${index}</span>${work?.folderName ? `<strong>${escapeHtml(work.folderName)}</strong>` : ''}${renderDriveValidityPill(workValidity)}</div><small class="drive-validity-detail">${escapeHtml(workValidity.detail)}</small>${employeeFolderTypes.map(([status, label]) => { const idKey = `${status}FolderId`; const nameKey = `${status}FolderName`; const folderId = work?.[idKey]; const folderLabel = work?.[`${status}FolderState`] === 'not-found' ? 'Pasta não existe/encontrada' : work?.[nameKey] || 'Pasta não liberada'; const validity = driveEmployeeRootValidity(work, status, driveCompanyView.ignored ? 'ignored' : driveCompanyView.archived); return `<div class="drive-work-employee-result"><div class="drive-work-employee-heading"><strong>${label}</strong>${renderDriveValidityPill(validity)}</div><small>${escapeHtml(folderLabel)}</small><small class="drive-validity-detail" title="${escapeHtml(validity.detail)}">${escapeHtml(validity.detail)}</small>${folderId ? `<button class="button button-light" data-action="open-assigned-drive-folder" data-type="work-employee" data-index="${index}" data-status="${status}">Visualizar pasta</button>${driveFolderLink(folderId, 'Abrir no Drive', 'button button-light')}` : ''}</div>`; }).join('')}</article>`;
  }).join('');
  const employeeFolderStatus = (folderId) => {
    const status = driveCompanyView.employeeFolderStatuses?.[folderId];
    if (driveCompanyView.employeeFolderStatusesLoading) return { label: 'Verificando…', detail: 'Analisando documentos nas subpastas', className: 'inactive' };
    if (!status) return { label: 'Não verificado', detail: 'Não foi possível verificar os documentos', className: 'inactive' };
    if (!status.complete) return { label: 'Incompleto', detail: 'A pasta tem muitos níveis ou itens para concluir a verificação', className: 'expiring' };
    if (status.invalid) return {
      label: 'Inválido',
      displayLabel: `${status.invalid} ${status.invalid === 1 ? 'Inválido' : 'Inválidos'}`,
      detail: `${status.invalid} tipo(s) inválido(s)`,
      className: 'expired',
    };
    if (status.noDate) return { label: 'Revisar', detail: `${status.noDate} tipo(s) sem data`, className: 'expiring' };
    if (!status.files && status.ignoredFolders) return { label: 'Ignorado', detail: `${status.ignoredFolders} pasta(s) não numérica(s) fora da análise`, className: 'inactive' };
    if (!status.files) return { label: 'Sem documentos', detail: 'Nenhum arquivo encontrado nas subpastas', className: 'inactive' };
    if (status.valid) return { label: 'Tudo válido', detail: `${status.valid} tipo(s) válido(s)`, className: 'valid' };
    return { label: 'Tudo válido', detail: `${status.valid} documento(s) válidos`, className: 'valid' };
  };
  return `<div class="record-page">
    <div class="record-toolbar"><button class="button button-light" data-action="drive-company-list-back">← ${driveCompanyView.returnPage === 'company-detail' ? 'Voltar para empreiteira' : driveCompanyView.returnPage === 'employees' ? 'Voltar para colaboradores' : 'Voltar para empreiteiras'}</button>${driveCompanyView.viewingAssignmentType && !driveCompanyView.folderTrail.length && Number(driveCompanyView.assignments.workCount) > 1 ? '<button class="button button-light" data-action="drive-assigned-folders-back">← Pastas liberadas</button>' : ''}${driveCompanyView.viewingAssignmentType && driveCompanyView.folderTrail.length ? '<button class="button button-light" data-action="drive-company-back">← Voltar uma pasta</button>' : ''}${renderDriveRevalidateButton(driveCompany)}${driveFolderLink(driveCompanyView.folderId, '↗ Abrir esta pasta no Drive', 'button button-light')}<span class="pill active">Drive · somente leitura</span></div>
    <section class="surface record-hero"><span class="company-avatar record-avatar">${initials(driveCompanyView.companyName)}</span><div class="record-identity"><span class="eyebrow">EMPREITEIRA DO DRIVE</span><h2>${escapeHtml(driveCompanyView.companyName)}</h2><p>${escapeHtml(path || driveCompanyView.companyName)} · pasta compartilhada</p><small class="record-author">Dados exibidos para consulta. O Drive não será alterado.</small><span class="pill ${driveCompanyView.archived ? 'inactive' : 'active'}">${driveCompanyView.archived ? 'Desligada' : 'Ativa'}</span></div>${canManageRecords ? '<button class="button button-primary drive-config-button" data-action="configure-drive-company">Configurar Empreiteira</button>' : ''}</section>
    ${showWorkSelection && !employeeFolderView ? `<section class="surface record-section drive-folder-assignment"><div class="section-heading"><div><h2>Obras e pastas de funcionários (${workCount})</h2><p>Selecione uma obra e depois a pasta de funcionários para consultar.</p></div><span class="pill active">Somente consulta</span></div><div class="drive-assignment-grid">${workCards}</div></section>` : ''}
    ${needsFolderChoice && workCount === 1 && driveCompanyView.assignmentsLoading ? '<section class="surface record-section"><div class="no-data"><strong>Carregando a única obra configurada…</strong></div></section>' : ''}
    ${needsFolderChoice && workCount === 1 && !driveCompanyView.assignmentsLoading ? '<section class="surface record-section"><div class="no-data"><strong>A pasta desta obra ainda não foi configurada</strong><small>Um administrador precisa selecionar as pastas de funcionários.</small></div></section>' : ''}
    ${!needsFolderChoice ? `<div class="record-stat-grid"><article class="surface record-stat"><span>${employeeFolderView ? `COLABORADORES ${driveCompanyView.viewingEmployeeStatus === 'active' ? 'ATIVOS' : driveCompanyView.viewingEmployeeStatus === 'pj' ? 'PJ' : 'DESLIGADOS'}` : 'PASTAS NESTA ETAPA'}</span><strong>${folders.length}</strong></article><article class="surface record-stat"><span>ARQUIVOS NESTA PASTA</span><strong>${files.length}</strong></article><article class="surface record-stat"><span>${employeeFolderView ? 'OBRA' : 'ORIGEM'}</span><strong>${employeeFolderView ? escapeHtml(selectedWork?.folderName || `Obra ${driveCompanyView.viewingWorkIndex || ''}`) : 'Google Drive'}</strong></article></div>
    <section class="surface record-section"><div class="section-heading"><div><h2>${employeeFolderView ? 'Colaboradores' : 'Conteúdo da pasta selecionada'}</h2><p>${employeeFolderView ? 'Consulte os funcionários e abra suas pastas de documentos.' : 'Abra as pastas para continuar navegando ou visualize os arquivos disponíveis.'}</p></div></div>
      ${employeeFolderView ? `<div class="section-tabs">${employeeFolderTypes.map(([status, label]) => `<button type="button" class="${driveCompanyView.viewingEmployeeStatus === status ? 'active' : ''}" data-action="open-assigned-drive-folder" data-type="work-employee" data-index="${driveCompanyView.viewingWorkIndex}" data-status="${status}" ${!selectedWork?.[`${status}FolderId`] ? 'disabled' : ''}>${label} (${employeeCountsByStatus[status] ?? '…'})</button>`).join('')}</div>` : ''}
      ${driveCompanyView.loading ? '<div class="no-data"><strong>Carregando conteúdo do Drive…</strong></div>' : driveCompanyView.error ? `<div class="no-data"><strong>Não foi possível carregar esta pasta</strong><small>${escapeHtml(driveCompanyView.error)}</small></div>` : ''}
      ${!driveCompanyView.loading && !driveCompanyView.error ? `<div class="record-people">${folders.map((folder) => { const validity = employeeFolderView ? employeeFolderStatus(folder.id) : null; const statusLabel = driveCompanyView.viewingEmployeeStatus === 'active' ? 'Ativo' : driveCompanyView.viewingEmployeeStatus === 'pj' ? 'PJ' : 'Desligado'; const statusClass = driveCompanyView.viewingEmployeeStatus === 'pj' ? 'pj' : driveCompanyView.viewingEmployeeStatus; return `<article class="record-person"><div class="record-person-main"><span class="avatar">${initials(folder.name || 'Pasta')}</span><span class="record-person-copy"><strong>${escapeHtml(folder.name || 'Pasta sem nome')}</strong><small>${employeeFolderView ? `${escapeHtml(validity.detail)} · somente consulta` : 'Pasta do Drive · somente consulta'}</small></span>${employeeFolderView ? `<span class="pill ${statusClass}">${statusLabel}</span><span class="pill ${validity.className}">${validity.displayLabel || validity.label}</span>` : ''}</div><div class="access-options">${employeeFolderView ? `<button class="row-access-button quick" data-action="quick-drive-employee" data-id="${escapeHtml(folder.id)}" data-value="${escapeHtml(folder.name || 'Colaborador')}">Acesso rápido</button>` : ''}<button class="row-access-button full" data-action="${employeeFolderView ? 'open-drive-employee' : 'drive-company-open-folder'}" data-id="${escapeHtml(folder.id)}" data-value="${escapeHtml(folder.name || 'Pasta')}">${employeeFolderView ? 'Acesso completo' : 'Abrir pasta'}</button>${driveFolderLink(folder.id)}</div></article>`; }).join('')}${files.map((file) => `<article class="record-person"><div class="record-person-main"><span class="avatar">▤</span><span class="record-person-copy"><strong>${escapeHtml(file.name || 'Arquivo sem nome')}</strong><small>${escapeHtml(file.mimeType || 'Arquivo')}${file.modifiedTime ? ` · Atualizado ${escapeHtml(new Date(file.modifiedTime).toLocaleDateString('pt-BR'))}` : ''}</small></span></div><div class="access-options">${file.webViewLink ? `<a class="row-access-button full" href="${escapeHtml(file.webViewLink)}" target="_blank" rel="noopener noreferrer">Abrir arquivo no Drive</a>` : '<span class="settings-note">Sem link disponível</span>'}</div></article>`).join('')}${!folders.length && !files.length ? `<div class="no-data"><strong>${employeeFolderView ? `Nenhum funcionário ${driveCompanyView.viewingEmployeeStatus === 'active' ? 'ativo' : driveCompanyView.viewingEmployeeStatus === 'pj' ? 'PJ' : 'desligado'} nesta obra` : 'Nenhuma pasta ou arquivo nesta etapa'}</strong></div>` : ''}</div>` : ''}
    </section>` : ''}
  </div>`;
}

function renderDriveEmployeePage() {
  const employee = driveCompanyView.driveEmployee;
  const folders = (driveCompanyView.entries || []).filter((entry) => entry.mimeType === 'application/vnd.google-apps.folder');
  const files = (driveCompanyView.entries || []).filter((entry) => entry.mimeType !== 'application/vnd.google-apps.folder');
  const status = driveCompanyView.viewingEmployeeStatus === 'active' ? 'Ativo' : driveCompanyView.viewingEmployeeStatus === 'pj' ? 'PJ' : 'Desligado';
  const workName = driveCompanyView.assignments.workFolders?.find((work) => Number(work.index) === Number(driveCompanyView.viewingWorkIndex))?.folderName || `Obra ${driveCompanyView.viewingWorkIndex || ''}`;
  const employeeRootView = driveCompanyView.folderId === employee.id;
  const folderValidity = (folderId, folderName = '') => {
    if (driveCompanyView.ignored) return { label: 'Ignorado', detail: 'Empreiteira excluída da verificação pelo administrador', className: 'inactive' };
    if (!/^\d/.test(String(folderName))) return { label: 'Ignorado', detail: 'O nome não começa com número; pasta fora da análise', className: 'inactive' };
    if (driveCompanyView.documentFolderStatusesLoading) return { label: 'Verificando…', detail: 'Analisando arquivos da pasta', className: 'inactive' };
    const result = driveCompanyView.documentFolderStatuses?.[folderId];
    if (!result) return { label: 'Não verificado', detail: 'Não foi possível verificar esta pasta', className: 'expiring' };
    if (!result.complete) return { label: 'Parcial', date: result.latestDate ? formatDate(result.latestDate) : '', detail: 'A análise não percorreu todas as subpastas', className: 'expiring' };
    if (result.rule === 'presence') return result.status === 'valid'
      ? { label: 'Válido', detail: `${result.files} arquivo(s) encontrado(s); data não exigida`, className: 'valid' }
      : { label: 'Sem arquivos', detail: 'Pasta vazia; é necessário ao menos um arquivo', className: 'expired' };
    if (result.status === 'valid') return { label: 'Válido', date: formatDate(result.latestDate), detail: `Válida até ${formatDate(result.expiresOn)}`, className: 'valid' };
    if (result.status === 'expired') return { label: 'Inválido', date: formatDate(result.latestDate), detail: `Venceu em ${formatDate(result.expiresOn)}`, className: 'expired' };
    if (result.status === 'review') return { label: 'Revisar', date: formatDate(result.latestDate), detail: `${result.noDateFiles} arquivo(s) sem data`, className: 'expiring' };
    if (result.status === 'no-date') return { label: 'Sem data', detail: 'Não foi encontrada data nos nomes dos arquivos', className: 'expiring' };
    if (result.status === 'empty') return { label: 'Sem arquivos', detail: 'Nenhum arquivo encontrado; a pasta é considerada inválida', className: 'expired' };
    return { label: 'Sem arquivos', detail: 'Nenhum arquivo encontrado nesta pasta', className: 'expired' };
  };
  const latestFiles = latestDriveFileIds(files);
  const latestDocuments = files.filter((file) => latestFiles.has(file.id));
  const validity = latestDocuments.map((file) => driveFileDateDetails(file.name)).filter(Boolean);
  const validCount = validity.filter((item) => item.status === 'valid').length;
  const expiredCount = validity.filter((item) => item.status === 'expired').length;
  const rootSummaries = folders.map((folder) => driveCompanyView.documentFolderStatuses?.[folder.id]).filter(Boolean);
  const summaryCounts = driveCompanyView.ignored
    ? { valid: 0, invalid: 0, noDate: 0, ignored: folders.length, incomplete: 0 }
    : employeeRootView && rootSummaries.length
    ? { valid: rootSummaries.filter((item) => item.status === 'valid' && item.complete).length, invalid: rootSummaries.filter((item) => ['expired', 'empty'].includes(item.status)).length, noDate: rootSummaries.filter((item) => ['no-date', 'review'].includes(item.status)).length, ignored: rootSummaries.filter((item) => item.status === 'ignored').length, incomplete: rootSummaries.filter((item) => !item.complete).length }
    : { valid: validCount, invalid: expiredCount, noDate: latestDocuments.length - validity.length, ignored: 0, incomplete: 0 };
  const documentRows = [...folders.map((folder) => { const result = folderValidity(folder.id, folder.name); return `<article class="record-person"><div class="record-person-main"><span class="avatar">▰</span><span class="record-person-copy"><strong>${escapeHtml(folder.name || 'Pasta sem nome')}</strong><small>${driveCompanyView.ignored ? 'Verificação ignorada pelo administrador · somente consulta' : employeeRootView ? `${escapeHtml(result.detail)} · somente consulta` : 'Pasta de documentos do Drive · somente consulta'}</small></span>${employeeRootView ? `<span class="pill drive-document-validity ${result.className}">${result.label}${result.date ? ` · ${result.date}` : ''}</span>` : ''}</div><div class="access-options"><button class="row-access-button full" data-action="drive-company-open-folder" data-id="${escapeHtml(folder.id)}" data-value="${escapeHtml(folder.name || 'Pasta')}">Abrir pasta</button>${driveFolderLink(folder.id)}</div></article>`; }), ...files.map((file) => { const date = driveCompanyView.ignored ? null : driveFileDateDetails(file.name); const isLatest = latestFiles.has(file.id); return `<article class="record-person"><div class="record-person-main"><span class="avatar">▤</span><span class="record-person-copy"><strong>${escapeHtml(file.name || 'Arquivo sem nome')}</strong><small>${driveCompanyView.ignored ? 'Verificação ignorada pelo administrador · somente consulta' : !isLatest ? 'Versão anterior · fora da validação' : date ? `Data no nome: ${formatDate(date.issueDate)} · validade até ${formatDate(date.expiresOn)}` : 'Data não identificada no nome'}${file.modifiedTime ? ` · Atualizado ${escapeHtml(new Date(file.modifiedTime).toLocaleDateString('pt-BR'))}` : ''}</small></span><span class="pill ${driveCompanyView.ignored ? 'inactive' : !isLatest ? 'inactive' : date?.status || 'inactive'}">${driveCompanyView.ignored ? 'Ignorado' : !isLatest ? 'Anterior' : date ? (date.status === 'expired' ? 'Inválido' : 'Válido') : 'Sem data'}</span></div><div class="access-options">${file.webViewLink ? `<a class="row-access-button full" href="${escapeHtml(file.webViewLink)}" target="_blank" rel="noopener noreferrer">Abrir arquivo no Drive</a>` : '<span class="settings-note">Sem link disponível</span>'}</div></article>`; })].join('');
  return `<div class="record-page">
    <div class="record-toolbar"><button class="button button-light" data-action="drive-employee-back">← ${driveCompanyView.folderTrail.length > 1 ? 'Voltar uma pasta' : 'Voltar para colaboradores'}</button>${driveFolderLink(driveCompanyView.folderId, '↗ Abrir pasta no Drive', 'button button-light')}<span class="pill active">Drive · somente leitura</span></div>
    <section class="surface record-hero"><span class="avatar record-avatar">${initials(employee.name)}</span><div class="record-identity"><span class="eyebrow">COLABORADOR DO DRIVE</span><h2>${escapeHtml(employee.name)}</h2><p>${escapeHtml(driveCompanyView.companyName)} · ${escapeHtml(workName)}</p><small class="record-author">Pasta de funcionário compartilhada. O Drive não será alterado.</small><span class="pill ${driveCompanyView.viewingEmployeeStatus}">${status}</span></div></section>
    <div class="record-facts surface"><div><span>EMPREITEIRA ATUAL</span><strong>${escapeHtml(driveCompanyView.companyName)}</strong></div><div><span>ATUAÇÃO NA OBRA</span><strong>${escapeHtml(workName)}</strong></div><div><span>STATUS</span><strong>${status}</strong></div><div><span>DOCUMENTOS MAIS RECENTES</span><strong>${driveCompanyView.ignored ? 'Verificação ignorada pelo administrador' : employeeRootView ? `${summaryCounts.valid} válidos · ${summaryCounts.invalid} inválidos · ${summaryCounts.noDate} sem data${summaryCounts.ignored ? ` · ${summaryCounts.ignored} ignorados` : ''}${summaryCounts.incomplete ? ` · ${summaryCounts.incomplete} parciais` : ''}` : `${validCount} válidos · ${expiredCount} inválidos · ${latestDocuments.length - validity.length} sem data`}</strong></div></div>
    <section class="surface record-section"><div class="section-heading"><div><h2>Pastas de documentos</h2><p>${employeeRootView ? 'A linha de cada tipo mostra a data e a validade do arquivo mais recente.' : 'Para cada tipo de documento, a validade considera somente o arquivo com a data mais recente no nome.'}</p></div>${driveCompanyView.folderTrail.length > 1 ? '<button class="button button-light" data-action="drive-company-back">← Voltar uma pasta</button>' : ''}</div>
      ${driveCompanyView.loading ? '<div class="no-data"><strong>Carregando documentos do Drive…</strong></div>' : driveCompanyView.error ? `<div class="no-data"><strong>Não foi possível carregar os documentos</strong><small>${escapeHtml(driveCompanyView.error)}</small></div>` : `<div class="record-people">${documentRows || '<div class="no-data"><strong>Nenhum documento nesta pasta</strong></div>'}</div>`}
    </section>
  </div>`;
}

function renderDriveCompanyConfigPage() {
  const folders = (driveCompanyView.entries || []).filter((entry) => entry.mimeType === 'application/vnd.google-apps.folder');
  const files = (driveCompanyView.entries || []).filter((entry) => entry.mimeType !== 'application/vnd.google-apps.folder');
  const path = [...driveCompanyView.folderTrail.map((item) => item.name), driveCompanyView.folderName].filter(Boolean).join(' / ');
  const rows = [...folders.map((folder) => `<article class="record-person"><div class="record-person-main"><span class="avatar">▰</span><span class="record-person-copy"><strong>${escapeHtml(folder.name || 'Pasta sem nome')}</strong><small>Pasta do Drive · somente consulta</small></span></div><div class="access-options"><button class="row-access-button full" data-action="drive-company-open-folder" data-id="${escapeHtml(folder.id)}" data-value="${escapeHtml(folder.name || 'Pasta')}">Abrir pasta</button>${driveFolderLink(folder.id)}</div></article>`), ...files.map((file) => `<article class="record-person"><div class="record-person-main"><span class="avatar">▤</span><span class="record-person-copy"><strong>${escapeHtml(file.name || 'Arquivo sem nome')}</strong><small>${escapeHtml(file.mimeType || 'Arquivo')}</small></span></div><div class="access-options">${file.webViewLink ? `<a class="row-access-button full" href="${escapeHtml(file.webViewLink)}" target="_blank" rel="noopener noreferrer">Abrir arquivo no Drive</a>` : ''}</div></article>`)].join('');
  const validityRules = driveValidityRules;
  const validityOptions = [[0, 'N/A'], [1, '1 mês'], [3, '3 meses'], [6, '6 meses'], [12, '1 ano'], [18, '1.5 anos'], [24, '2 anos']];
  const validitySection = `<section class="surface record-section"><div class="section-heading"><div><h2>Validades</h2><p>Configure o prefixo numérico de cada pasta de documento e o prazo usado na análise.</p></div><div class="section-heading-actions"><button class="button button-light" data-action="reset-drive-validity-rules">Restaurar padrões</button><button class="button button-primary" data-action="save-drive-validity-rules" ${validityRules.length ? '' : 'disabled'}>Salvar validades</button></div></div><div class="drive-validity-rules">${validityRules.map((rule,index)=>`<div class="drive-validity-rule"><strong>${escapeHtml(rule.name)}</strong><div class="drive-validity-number"><label>Número<input type="number" min="0" max="999" step="1" data-validity-number="${index}" value="${rule.number === 'N/A' ? '' : escapeHtml(rule.number)}" ${rule.number === 'N/A' ? 'disabled' : ''}></label><label class="drive-validity-na"><input type="checkbox" data-validity-na="${index}" ${rule.number === 'N/A' ? 'checked' : ''}><span>N/A</span></label></div><label>Validade <input type="range" min="0" max="6" step="1" value="${validityOptions.findIndex(([months])=>months===Number(rule.months))}" data-validity-months="${index}" ${rule.number === 'N/A' ? 'disabled' : ''}><span data-validity-label="${index}">${validityOptions.find(([months])=>months===Number(rule.months))?.[1]||'2 anos'}</span></label></div>`).join('')}</div></section>`;
  const workCards = Array.from({ length: Number(driveCompanyView.assignments.workCount) || 1 }, (_, offset) => {
    const index = offset + 1;
    const work = driveCompanyView.assignments.workFolders?.find((item) => Number(item.index) === index);
    return `<article class="drive-assignment-item drive-work-config"><span>Obra ${index}</span><strong>${driveCompanyView.assignmentsLoading ? 'Carregando configuração…' : escapeHtml(work?.folderName || 'Pasta da obra não selecionada')}</strong><div class="section-heading-actions"><button class="button button-light" data-action="assign-drive-work-current-folder" data-index="${index}" ${driveCompanyView.loading ? 'disabled' : ''}>Usar pasta atual para a obra</button>${work?.folderId ? `<button class="text-button" data-action="open-assigned-drive-folder" data-type="work" data-index="${index}">Abrir pasta da obra</button>${driveFolderLink(work.folderId, '↗ Abrir no Drive', 'text-button')}<button class="button button-danger button-small" data-action="clear-drive-work-folder" data-index="${index}">Remover pasta da obra</button>` : ''}</div><div class="drive-work-employee-config">${[['active', 'Funcionários ativos'], ['inactive', 'Funcionários desligados'], ['pj', 'PJ']].map(([status, label]) => { const idKey = `${status}FolderId`; const nameKey = `${status}FolderName`; const folderId = work?.[idKey]; const folderLabel = work?.[`${status}FolderState`] === 'not-found' ? 'Pasta não existe/encontrada' : work?.[nameKey] || 'Pasta não selecionada'; return `<div class="drive-work-employee-item"><span>${label}</span><strong>${escapeHtml(folderLabel)}</strong><div class="section-heading-actions"><button class="button button-light" data-action="assign-drive-work-employee-current" data-index="${index}" data-status="${status}" ${driveCompanyView.loading || !work?.folderId ? 'disabled' : ''}>Usar pasta atual</button><button class="button button-light" data-action="mark-drive-work-employee-not-found" data-index="${index}" data-status="${status}" ${driveCompanyView.loading || !work?.folderId ? 'disabled' : ''}>Pasta não existe/encontrada</button>${folderId ? `<button class="text-button" data-action="open-assigned-drive-folder" data-type="work-employee" data-index="${index}" data-status="${status}">Abrir pasta</button>${driveFolderLink(folderId, '↗ Drive', 'text-button')}<button class="button button-danger button-small" data-action="clear-drive-work-employee" data-index="${index}" data-status="${status}">Remover seleção</button>` : ''}</div></div>`; }).join('')}</div></article>`;
  }).join('');
  return `<div class="record-page"><div class="record-toolbar"><button class="button button-light" data-action="close-drive-company-config">← Voltar para empreiteira</button>${driveFolderLink(driveCompanyView.folderId, '↗ Abrir pasta atual no Drive', 'button button-light')}<span class="pill active">Configuração · administrador e gestor</span></div>
    <section class="surface record-hero"><span class="company-avatar record-avatar">${initials(driveCompanyView.companyName)}</span><div class="record-identity"><span class="eyebrow">CONFIGURAR EMPREITEIRA</span><h2>${escapeHtml(driveCompanyView.companyName)}</h2><p>Configure as obras e selecione, dentro de cada uma, as pastas de funcionários ativos, desligados e PJ.</p><small class="record-author">A configuração será compartilhada com a equipe. O Drive não será alterado.</small></div></section>
    ${canManageRecords ? `<section class="surface record-section ignore-company-section"><div><h2>Ignorar empreiteira</h2><p>Se ativada, ela aparece na aba “Ignoradas” e não participa da verificação da documentação.</p></div>${renderIgnoreCompanySwitch(driveCompanyView.assignments.ignored ?? driveCompanyView.ignored, 'drive', driveCompanyView.companyFolderId, driveCompanyView.companyFolderId)}</section>` : ''}
    ${validitySection}
    <section class="surface record-section drive-folder-assignment"><div class="section-heading"><div><h2>Obras da empreiteira</h2><p>Escolha uma pasta para cada obra. Depois, navegue dentro dela e selecione as pastas dos funcionários.</p></div><span class="pill active">De 1 a 4 obras</span></div><div class="section-tabs drive-work-count" role="group" aria-label="Quantidade de obras">${[1, 2, 3, 4].map((count) => `<button type="button" class="${Number(driveCompanyView.assignments.workCount || 1) === count ? 'active' : ''}" data-action="set-drive-work-count" data-value="${count}" aria-pressed="${Number(driveCompanyView.assignments.workCount || 1) === count}">${count} ${count === 1 ? 'obra' : 'obras'}</button>`).join('')}</div><p class="settings-note drive-current-path">Pasta atual no Drive: <strong>${escapeHtml(path || driveCompanyView.companyName)}</strong></p><div class="drive-assignment-grid">${workCards}</div></section>
    <section class="surface record-section"><div class="section-heading"><div><h2>Pastas e arquivos do Drive</h2><p>Abra as pastas até chegar à pasta dos funcionários.</p></div>${driveCompanyView.folderTrail.length ? '<button class="button button-light" data-action="drive-company-back">← Voltar uma pasta</button>' : ''}</div>${driveCompanyView.loading ? '<div class="no-data"><strong>Carregando conteúdo do Drive…</strong></div>' : driveCompanyView.error ? `<div class="no-data"><strong>Não foi possível carregar esta pasta</strong><small>${escapeHtml(driveCompanyView.error)}</small></div>` : `<div class="record-people">${rows || '<div class="no-data"><strong>Nenhuma pasta ou arquivo nesta etapa</strong></div>'}</div>`}</section>
  </div>`;
}

function renderEmployeePage(employee) {
  if (!employee) return '<div class="surface no-data"><strong>Colaborador não encontrado</strong><button class="button button-light" data-action="back-to-record-list">← Voltar para colaboradores</button></div>';
  const docs = docsForEmployee(employee.id);
  const history = [...employee.history].reverse();
  const company = companyById(employee.companyId);
  const backLabel = record?.returnPage === 'company-detail' ? 'Voltar para empreiteira' : 'Voltar para colaboradores';
  const canTransfer = data.companies.some((item) => item.status === 'active' && item.id !== employee.companyId);
  return `<div class="record-page">
    <div class="record-toolbar"><button class="button button-light" data-action="back-to-record-list">← ${backLabel}</button><button class="button button-light" data-action="quick-employee" data-id="${employee.id}">◫ Prévia rápida</button>${isAdmin ? `<button class="button button-danger" data-action="delete-employee" data-id="${employee.id}">Excluir colaborador</button>` : ''}</div>
    <section class="surface record-hero"><span class="avatar record-avatar">${initials(employee.fullName)}</span><div class="record-identity"><span class="eyebrow">COLABORADOR</span><h2>${escapeHtml(employee.fullName)}</h2><p>${escapeHtml(companyName(employee.companyId))} · ${escapeHtml(employee.jobTitle || 'Atuação não informada')}</p><small class="record-author">${creatorText(employee.createdByName)}</small><span class="pill ${employee.status}">${employee.status === 'active' ? 'Ativo' : 'Desligado'}</span></div>${canManageRecords ? `<button class="button ${employee.status === 'active' ? 'button-danger' : 'button-light'}" data-action="toggle-employee-status" data-id="${employee.id}">${employee.status === 'active' ? 'Desligar colaborador' : 'Reativar colaborador'}</button>` : ''}</section>
    <div class="record-facts surface"><div><span>EMPREITEIRA ATUAL</span><strong>${escapeHtml(company?.name || 'Não vinculada')}</strong></div><div><span>ATUAÇÃO NA OBRA</span><strong>${escapeHtml(employee.jobTitle || 'Não informada')}</strong></div><div><span>DATA DE NASCIMENTO</span><strong>${formatDate(employee.birthDate)}</strong></div><div><span>DOCUMENTOS</span><strong>${docs.length} cadastrados</strong></div></div>
    <section class="surface record-section"><div class="section-heading"><div><h2>Pastas de documentos</h2><p>Organizadas por tipo; abra uma pasta para ver arquivos, validade e ajustes.</p></div>${canManageRecords ? '<button class="button button-primary" data-action="toggle-doc-form">＋ Adicionar documento</button>' : ''}</div>
      ${showDocumentForm && canManageRecords ? renderDocumentForm() : ''}
      ${renderDocumentFolders(employee.id)}
    </section>
    <div class="record-lower-grid"><section class="surface record-section"><div class="section-heading"><div><h2>Histórico de empreiteiras</h2><p>Transferências e vínculos registrados.</p></div></div><div class="history">${history.map((item) => `<div class="history-row"><i class="history-dot ${item.endDate ? '' : 'current'}"></i><span><strong>${escapeHtml(companyName(item.companyId))}</strong><small>${formatDate(item.startDate)} – ${item.endDate ? formatDate(item.endDate) : 'atual'}</small><small class="record-author">${creatorText(item.createdByName)}</small></span></div>`).join('') || '<div class="no-data">Sem histórico cadastrado.</div>'}</div></section>
      ${employee.status === 'active' && canManageRecords ? `<section class="surface record-section"><div class="section-heading"><div><h2>Transferir colaborador</h2><p>O histórico é atualizado e os documentos acompanham o colaborador.</p></div></div><div class="transfer-controls"><select id="transfer-target"><option value="">Selecione a empreiteira</option>${data.companies.filter((item) => item.status === 'active' && item.id !== employee.companyId).map((item) => `<option value="${item.id}">${escapeHtml(item.name)}</option>`).join('')}</select><button class="button button-light" data-action="transfer-employee" data-id="${employee.id}" ${canTransfer ? '' : 'disabled'}>Transferir</button></div></section>` : ''}
    </div>
  </div>`;
}

function getPendingDocuments(daysBefore = Number(data.notifications.daysBefore) || 60) {
  const today = todayISO();
  const upperBound = addDays(today, Number(daysBefore) || 60);
  return data.documents.filter((document) => {
    const employee = employeeById(document.employeeId);
    const company = companyById(employee?.companyId);
    if (!employee || employee.status !== 'active' || company?.status !== 'active' || companyIgnored(company) || document.expiresOn < today || document.expiresOn > upperBound) return false;
    return !data.documents.some((newer) => newer.employeeId === document.employeeId && newer.type === document.type && newer.issueDate > document.issueDate);
  }).map((document) => {
    const employee = employeeById(document.employeeId);
    return { company: companyName(employee.companyId), work: employee.workName || '—', employee: employee.fullName, document: document.type, expiresOn: document.expiresOn };
  });
}

function renderDrawer() {
  if (!drawer) { overlayRoot.innerHTML = ''; return; }
  if (drawer.type === 'employee') overlayRoot.innerHTML = renderEmployeeDrawer(employeeById(drawer.id));
  if (drawer.type === 'company') overlayRoot.innerHTML = renderCompanyDrawer(companyById(drawer.id));
  if (drawer.type === 'drive-company') overlayRoot.innerHTML = renderDriveCompanyDrawer(drawer.companyFolderId);
  if (drawer.type === 'accessibility') overlayRoot.innerHTML = renderAccessibilityModal();
  if (drawer.type === 'email-preview') overlayRoot.innerHTML = renderEmailPreview();
  if (drawer.type === 'drive-info') overlayRoot.innerHTML = renderDriveInfo();
  if (drawer.type === 'drive-employee') overlayRoot.innerHTML = renderDriveEmployeeDrawer(drawer);
}

function renderDriveEmployeeDrawer(employee) {
  const workName = driveCompanyView.assignments.workFolders?.find((work) => Number(work.index) === Number(driveCompanyView.viewingWorkIndex))?.folderName || driveCompanyView.companyName;
  const status = driveCompanyView.viewingEmployeeStatus === 'inactive' ? 'Desligado' : driveCompanyView.viewingEmployeeStatus === 'pj' ? 'PJ' : 'Ativo';
  const documents = employee.entries || [];
  const folders = documents.filter((entry) => entry.mimeType === 'application/vnd.google-apps.folder');
  const files = documents.filter((entry) => entry.mimeType !== 'application/vnd.google-apps.folder');
  const folderStatus = (folder) => {
    if (!/^\d/.test(String(folder.name || ''))) return { label: 'Ignorado', detail: 'O nome não começa com número; pasta fora da análise · somente consulta', className: 'inactive' };
    const result = employee.folderStatuses?.[folder.id];
    if (employee.loading || employee.validityLoading) return { label: 'Verificando…', detail: 'Analisando a documentação', className: 'inactive' };
    if (!result) return { label: 'Não verificado', detail: 'Não foi possível verificar esta pasta', className: 'expiring' };
    if (!result.complete) return { label: 'Parcial', detail: 'A análise não percorreu toda a pasta', className: 'expiring' };
    if (result.rule === 'presence') return result.status === 'valid' ? { label: 'Válido', date: '', detail: `${result.files} arquivo(s) encontrado(s); data não exigida · somente consulta`, className: 'valid' } : { label: 'Sem arquivos', date: '', detail: 'Pasta vazia; é necessário ao menos um arquivo · somente consulta', className: 'expired' };
    if (result.status === 'valid') return { label: 'Válido', date: result.latestDate ? formatDate(result.latestDate) : '', detail: `Válida até ${formatDate(result.expiresOn)} · somente consulta`, className: 'valid' };
    if (result.status === 'expired') return { label: 'Inválido', date: result.latestDate ? formatDate(result.latestDate) : '', detail: `Venceu em ${formatDate(result.expiresOn)} · somente consulta`, className: 'expired' };
    if (result.status === 'review') return { label: 'Revisar', date: result.latestDate ? formatDate(result.latestDate) : '', detail: `${result.noDateFiles} arquivo(s) sem data · somente consulta`, className: 'expiring' };
    if (result.status === 'no-date') return { label: 'Sem data', date: '', detail: 'Nenhuma data encontrada nos nomes · somente consulta', className: 'expiring' };
    return { label: 'Sem arquivos', date: '', detail: 'Nenhum arquivo encontrado; a pasta é considerada inválida · somente consulta', className: 'expired' };
  };
  const currentFolder = employee.openFolderId ? (folders.find((folder) => folder.id === employee.openFolderId) || { id: employee.openFolderId, name: employee.openFolderName || 'Subpasta' }) : null;
  const folderFiles = currentFolder ? employee.contentsByFolderId?.[currentFolder.id] || [] : [];
  const latestIds = latestDriveFileIds(folderFiles);
  const contents = folderFiles.map((file) => {
    const isFolder = file.mimeType === 'application/vnd.google-apps.folder';
    const date = driveFileDateDetails(file.name);
    const latest = latestIds.has(file.id);
    return `<article class="record-person"><div class="record-person-main"><span class="avatar">${isFolder ? '▰' : '▤'}</span><span class="record-person-copy"><strong>${escapeHtml(file.name || (isFolder ? 'Pasta sem nome' : 'Arquivo sem nome'))}</strong><small>${isFolder ? 'Subpasta · somente consulta' : !latest ? 'Versão anterior · fora da validação' : date ? `Data no nome: ${formatDate(date.issueDate)} · válida até ${formatDate(date.expiresOn)} · somente consulta` : 'Data não identificada no nome · somente consulta'}</small></span>${!isFolder ? `<span class="pill ${!latest ? 'inactive' : date ? (date.status === 'expired' ? 'expired' : 'valid') : 'expiring'}">${!latest ? 'Anterior' : date ? (date.status === 'expired' ? 'Inválido' : 'Válido') : 'Sem data'}</span>` : ''}</div><div class="access-options">${isFolder ? `<button class="row-access-button full" data-action="quick-drive-documents-subfolder" data-id="${escapeHtml(file.id)}" data-value="${escapeHtml(file.name || 'Subpasta')}">Abrir pasta</button>${driveFolderLink(file.id, 'Abrir no Drive')}` : file.webViewLink ? `<a class="row-access-button full" href="${escapeHtml(file.webViewLink)}" target="_blank" rel="noopener noreferrer">Abrir arquivo no Drive</a>` : '<span class="settings-note">Sem link disponível</span>'}</div></article>`;
  }).join('');
  const rows = [...folders.map((folder) => { const result = folderStatus(folder); return `<article class="record-person"><div class="record-person-main"><span class="avatar">▰</span><span class="record-person-copy"><strong>${escapeHtml(folder.name || 'Pasta de documentos')}</strong><small>${escapeHtml(result.detail)}</small></span><span class="pill drive-document-validity ${result.className}">${result.label}${result.date ? ` · ${result.date}` : ''}</span></div><div class="access-options"><button class="row-access-button full" data-action="quick-drive-documents-folder" data-id="${escapeHtml(folder.id)}" data-value="${escapeHtml(folder.name || 'Pasta de documentos')}">Abrir pasta</button>${driveFolderLink(folder.id, 'Abrir no Drive')}</div></article>`; }), ...files.map((file) => `<article class="record-person"><div class="record-person-main"><span class="avatar">▤</span><span class="record-person-copy"><strong>${escapeHtml(file.name || 'Arquivo sem nome')}</strong><small>${escapeHtml(file.mimeType || 'Arquivo')} · somente consulta</small></span></div><div class="access-options">${file.webViewLink ? `<a class="row-access-button full" href="${escapeHtml(file.webViewLink)}" target="_blank" rel="noopener noreferrer">Abrir no Drive</a>` : '<span class="settings-note">Sem link disponível</span>'}</div></article>`)].join('');
  const documentPanel = currentFolder
    ? `<div class="drawer-section-title"><div><h3>${escapeHtml(currentFolder.name)}</h3><small>Arquivos desta pasta · somente consulta</small></div><button class="text-button" data-action="quick-drive-documents-back">← ${employee.openFolderTrail?.length ? 'Pasta anterior' : 'Pastas de documentos'}</button></div>${employee.loadingFolderId === currentFolder.id ? '<div class="no-data"><strong>Carregando arquivos…</strong></div>' : employee.folderLoadError ? `<div class="no-data"><strong>Não foi possível carregar esta pasta</strong><small>${escapeHtml(employee.folderLoadError)}</small></div>` : `<div class="record-people">${contents || '<div class="no-data"><strong>Nenhum arquivo nesta pasta</strong></div>'}</div>`}`
    : `<div class="drawer-section-title"><div><h3>Pastas de documentos</h3><small>A linha mostra o status e a data do arquivo mais recente.</small></div></div><div class="record-people">${rows || '<div class="no-data"><strong>Nenhuma documentação encontrada</strong></div>'}</div>`;
  return `<div class="scrim" data-action="close-overlay"></div><aside class="drawer" role="dialog" aria-label="Prévia rápida do colaborador do Drive"><div class="drawer-head"><div class="drawer-head-top"><span class="eyebrow">PRÉVIA RÁPIDA DO COLABORADOR</span><button class="close-button" data-action="close-overlay" aria-label="Fechar">×</button></div><span class="avatar" style="margin-top:17px;width:42px;height:42px">${initials(employee.name)}</span><h2>${escapeHtml(employee.name)}</h2><small class="record-author">${escapeHtml(driveCompanyView.companyName)} · ${escapeHtml(workName)}</small><span class="pill ${driveCompanyView.viewingEmployeeStatus}">${status}</span><button class="text-button drawer-open-page" data-action="open-drive-employee-from-drawer" data-id="${escapeHtml(employee.id)}" data-value="${escapeHtml(employee.name)}">Abrir ficha completa →</button></div><div class="drawer-body"><div class="drawer-facts"><div><span>EMPREITEIRA</span><strong>${escapeHtml(driveCompanyView.companyName)}</strong></div><div><span>OBRA</span><strong>${escapeHtml(workName)}</strong></div><div><span>DOCUMENTAÇÃO</span><strong>${employee.loading ? 'Carregando…' : `${folders.length} tipo(s) · ${files.length} arquivo(s) na raiz`}</strong></div></div><p class="settings-note">Dados consultados no Drive. O sistema não altera arquivos.</p>${employee.error ? `<div class="no-data"><strong>Não foi possível carregar a documentação</strong><small>${escapeHtml(employee.error)}</small></div>` : employee.loading ? '<div class="no-data"><strong>Carregando documentação do Drive…</strong></div>' : documentPanel}</div></aside>`;
}

function driveQuickPreviewRequest(employeeId) {
  const allowedRootId = driveCompanyView.permittedFolderRootId || driveCompanyView.employeeListFolderId || employeeId;
  const companyFolderId = driveCompanyView.companyFolderId || '';
  const key = `${employeeId}:${allowedRootId}:${companyFolderId}`;
  const cached = driveQuickPreviewCache.get(key);
  if (cached && (cached.expiresAt > Date.now() || cached.inFlight)) return cached;

  const request = { expiresAt: 0, inFlight: true, folderIds: [], data: null };
  const allowedRoot = `&allowedRootId=${encodeURIComponent(allowedRootId)}`;
  request.entriesPromise = apiRequest(`/drive/files?folderId=${encodeURIComponent(employeeId)}${allowedRoot}`)
    .then((result) => result.files || []);
  request.statusesPromise = request.entriesPromise.then(async (entries) => {
    request.folderIds = entries.filter((entry) => entry.mimeType === 'application/vnd.google-apps.folder' && /^\d/.test(String(entry.name || ''))).map((entry) => entry.id);
    if (!request.folderIds.length) return {};
    const result = await apiRequest(`/drive/folder-validity?folderIds=${encodeURIComponent(request.folderIds.join(','))}&allowedRootId=${encodeURIComponent(allowedRootId)}&companyFolderId=${encodeURIComponent(companyFolderId)}&today=${encodeURIComponent(todayISO())}`);
    return Object.fromEntries((result.folders || []).map((item) => [item.folderId, item]));
  }).catch(() => ({}));
  request.readyPromise = Promise.all([request.entriesPromise, request.statusesPromise]).then(([entries, folderStatuses]) => {
    request.data = { entries, folderStatuses };
    request.inFlight = false;
    request.expiresAt = Date.now() + DRIVE_QUICK_PREVIEW_CACHE_MS;
    while (driveQuickPreviewCache.size > 12) driveQuickPreviewCache.delete(driveQuickPreviewCache.keys().next().value);
    return request.data;
  }).catch((error) => {
    request.inFlight = false;
    driveQuickPreviewCache.delete(key);
    throw error;
  });
  driveQuickPreviewCache.set(key, request);
  return request;
}

function prefetchDriveQuickPreview(employeeId) {
  driveQuickPreviewRequest(employeeId).readyPromise.catch(() => {});
}

async function loadDriveQuickPreview(employee) {
  const validDrawer = () => drawer === employee && drawer.type === 'drive-employee';
  const request = driveQuickPreviewRequest(employee.id);
  try {
    const entries = await request.entriesPromise;
    if (!validDrawer()) return;
    employee.entries = entries;
    employee.contentsByFolderId ||= {};
    employee.loading = false;
    employee.validityLoading = request.folderIds.length > 0;
    renderDrawer();
    const folderStatuses = await request.statusesPromise;
    if (!validDrawer()) return;
    employee.folderStatuses = folderStatuses;
  } catch (error) {
    if (!validDrawer()) return;
    employee.error = error.message || 'Falha ao carregar a documentação do Drive.';
  } finally {
    if (validDrawer()) { employee.loading = false; employee.validityLoading = false; renderDrawer(); }
  }
}

async function loadDriveQuickDocumentFolder(folderId, folderName = '', nested = false) {
  if (drawer?.type !== 'drive-employee') return;
  const employee = drawer;
  if (!nested) employee.openFolderTrail = [];
  else if (employee.openFolderId) employee.openFolderTrail = [...(employee.openFolderTrail || []), { id: employee.openFolderId, name: employee.openFolderName }];
  employee.openFolderId = folderId;
  employee.openFolderName = folderName || employee.contentsByFolderId?.[folderId]?.name || 'Subpasta';
  employee.folderLoadError = '';
  const cached = employee.contentsByFolderId?.[folderId];
  employee.loadingFolderId = cached ? '' : folderId;
  renderDrawer();
  if (cached) return;
  try {
    const allowedRootId = driveCompanyView.permittedFolderRootId || driveCompanyView.employeeListFolderId || employee.id;
    const result = await apiRequest(`/drive/files?folderId=${encodeURIComponent(folderId)}&allowedRootId=${encodeURIComponent(allowedRootId)}`);
    if (drawer !== employee) return;
    employee.contentsByFolderId ||= {};
    employee.contentsByFolderId[folderId] = result.files || [];
  } catch (error) {
    if (drawer !== employee) return;
    employee.folderLoadError = error.message || 'Falha ao carregar esta pasta.';
  } finally {
    if (drawer === employee) { employee.loadingFolderId = ''; renderDrawer(); }
  }
}

function backDriveQuickDocumentFolder() {
  if (drawer?.type !== 'drive-employee') return;
  const previous = drawer.openFolderTrail?.pop();
  if (previous) {
    drawer.openFolderId = previous.id;
    drawer.openFolderName = previous.name;
  } else {
    delete drawer.openFolderId;
    delete drawer.openFolderName;
    drawer.openFolderTrail = [];
  }
  drawer.folderLoadError = '';
  renderDrawer();
}

function renderEmployeeDrawer(employee) {
  if (!employee) return '';
  const docs = docsForEmployee(employee.id);
  const history = [...employee.history].reverse();
  const status = employee.status === 'active' ? 'Ativo' : 'Desligado';
  return `<div class="scrim" data-action="close-overlay"></div><aside class="drawer" role="dialog" aria-label="Ficha do colaborador">
    <div class="drawer-head"><div class="drawer-head-top"><span class="eyebrow">PRÉVIA RÁPIDA DO COLABORADOR</span><button class="close-button" data-action="close-overlay" aria-label="Fechar">×</button></div><span class="avatar" style="margin-top:17px;width:42px;height:42px">${initials(employee.fullName)}</span><h2>${escapeHtml(employee.fullName)}</h2><small class="record-author">${creatorText(employee.createdByName)}</small><span class="pill ${employee.status}">${status}</span><button class="text-button drawer-open-page" data-action="view-employee" data-id="${employee.id}">Abrir página completa →</button></div>
    <div class="drawer-body"><div class="drawer-facts"><div><span>EMPREITEIRA</span><strong>${escapeHtml(companyName(employee.companyId))}</strong></div><div><span>ATUAÇÃO NA OBRA</span><strong>${escapeHtml(employee.jobTitle || 'Não informada')}</strong></div><div><span>NASCIMENTO</span><strong>${formatDate(employee.birthDate)}</strong></div></div>
      <div class="drawer-section-title"><div><h3>Pastas de documentos</h3><small>${docs.length} arquivo(s) em ${new Set(docs.map((item) => item.type)).size} pasta(s)</small></div>${canManageRecords ? '<button class="text-button" data-action="toggle-doc-form">＋ Adicionar</button>' : ''}</div>
      ${showDocumentForm && canManageRecords ? renderDocumentForm() : ''}
      <div class="doc-list">${renderDocumentFolders(employee.id)}</div>
      <div class="drawer-section-title"><div><h3>Histórico de empreiteiras</h3><small>Transferências e vínculos</small></div></div>
      <div class="history">${history.map((item) => `<div class="history-row"><i class="history-dot ${item.endDate ? '' : 'current'}"></i><span><strong>${escapeHtml(companyName(item.companyId))}</strong><small>${formatDate(item.startDate)} – ${item.endDate ? formatDate(item.endDate) : 'atual'}</small><small class="record-author">${creatorText(item.createdByName)}</small></span></div>`).join('') || '<div class="no-data">Sem histórico cadastrado.</div>'}</div>
      ${employee.status === 'active' && canManageRecords ? `<div class="transfer-box"><strong>Transferir para outra empreiteira</strong><div class="transfer-controls"><select id="transfer-target"><option value="">Selecione…</option>${data.companies.filter((company) => company.status === 'active' && company.id !== employee.companyId).map((company) => `<option value="${company.id}">${escapeHtml(company.name)}</option>`).join('')}</select><button class="button button-light button-small" data-action="transfer-employee" data-id="${employee.id}">Transferir</button></div></div>` : ''}
      ${canManageRecords ? `<div class="action-stack"><button class="button ${employee.status === 'active' ? 'button-danger' : 'button-light'}" data-action="toggle-employee-status" data-id="${employee.id}">${employee.status === 'active' ? 'Desligar colaborador' : 'Reativar colaborador'}</button></div>` : ''}
    </div></aside>`;
}

function renderDocument(document) {
  const status = expiryStatus(document);
  return `<article class="doc-card"><div class="doc-card-top"><span class="file-icon ${status}">▤</span><span class="doc-title"><strong>${escapeHtml(document.type)}</strong><small>${escapeHtml(document.fileName || 'Criado no Gestão SST')}</small><small class="record-author">${creatorText(document.createdByName)}</small></span><span class="pill ${status}">${statusText(status)}</span></div><div class="doc-dates"><span>Emitido<strong>${formatDate(document.issueDate)}</strong></span><span>Vence<strong>${formatDate(document.expiresOn)}</strong></span>${document.manual ? '<span class="pill active">Data ajustada</span>' : ''}</div>${canManageRecords ? `<div class="expiry-editor"><input type="date" data-expiry-draft="${document.id}" value="${formatInputDate(expiryDrafts[document.id] || document.expiresOn)}" aria-label="Editar vencimento"><button class="mini-button" data-action="save-expiry" data-id="${document.id}">Salvar data</button></div>` : ''}${isAdmin ? `<div class="doc-links"><button data-action="delete-document" data-id="${document.id}">Excluir documento do Gestão SST</button></div>` : ''}</article>`;
}

function renderDocumentFolders(employeeId) {
  const groups = docsForEmployee(employeeId).reduce((byType, item) => {
    if (!byType.has(item.type)) byType.set(item.type, []);
    byType.get(item.type).push(item);
    return byType;
  }, new Map());
  const folders = [...groups.entries()].map(([type, items]) => {
    items.sort((a, b) => b.issueDate.localeCompare(a.issueDate));
    return { type, items, latest: items[0] };
  }).sort((a, b) => a.type.localeCompare(b.type, 'pt-BR'));
  if (!folders.length) return '<div class="no-data"><strong>Nenhum documento cadastrado</strong><small>Adicione um documento ou conecte o Drive na versão integrada.</small></div>';
  return `<div class="document-folders">${folders.map(({ type, items, latest }) => {
    const key = `${employeeId}::${type}`;
    const isOpen = openDocumentFolders.has(key);
    const status = expiryStatus(latest);
    const validity = status === 'expired' ? 'VENCIDA' : status === 'expiring' ? 'VÁLIDA · A VENCER' : 'VÁLIDA';
    const countLabel = items.length === 1 ? '1 arquivo' : `${items.length} arquivos`;
    return `<section class="document-folder ${isOpen ? 'is-open' : ''}"><button class="document-folder-head" data-action="toggle-document-folder" data-id="${employeeId}" data-value="${escapeHtml(type)}" aria-expanded="${isOpen}"><span class="folder-icon">▰</span><span class="folder-copy"><strong>${escapeHtml(type)}</strong><small>Emissão mais recente: ${formatDate(latest.issueDate)} · vence ${formatDate(latest.expiresOn)}</small></span><span class="pill ${status}">${validity}</span><span class="folder-count">${countLabel}</span><span class="folder-chevron">⌄</span></button>${isOpen ? `<div class="document-folder-files">${items.map((item) => renderDocument(item)).join('')}</div>` : ''}</section>`;
  }).join('')}</div>`;
}

function renderDocumentForm() {
  const types = ['Ordem de serviço', 'ASO', 'Ficha de EPI', 'Termo de uniforme', 'NR-06', 'NR-10', 'NR-11', 'NR-12', 'NR-18', 'NR-33', 'NR-35', 'Autorização para trabalho em altura'];
  return `<form class="form-grid" data-form="document"><label class="field">Tipo de documento<select name="type">${types.map((type) => `<option>${type}</option>`).join('')}</select></label><label class="field">Data de emissão<input name="issueDate" type="date" required><small>O sistema sugere o vencimento dois anos depois.</small></label><label class="field">Vencimento manual <small>opcional</small><input name="expiresOn" type="date"></label><p class="hint">Este cadastro fica no Gestão SST e não modifica o Google Drive.</p><button class="button button-primary">Salvar no sistema</button></form>`;
}

function renderCompanyDrawer(company) {
  if (!company) return '';
  const employees = data.employees.filter((employee) => employee.companyId === company.id && employee.status === companyTab).sort((a, b) => a.fullName.localeCompare(b.fullName, 'pt-BR'));
  const activeCount = data.employees.filter((employee) => employee.companyId === company.id && employee.status === 'active').length;
  const inactiveCount = data.employees.filter((employee) => employee.companyId === company.id && employee.status === 'inactive').length;
  return `<div class="scrim" data-action="close-overlay"></div><aside class="drawer narrow" role="dialog" aria-label="Prévia rápida da empreiteira"><div class="drawer-head"><div class="drawer-head-top"><span class="eyebrow">PRÉVIA RÁPIDA DA EMPREITEIRA</span><button class="close-button" data-action="close-overlay">×</button></div><span class="company-avatar" style="width:42px;height:42px;margin-top:17px">${initials(company.name)}</span><h2>${escapeHtml(company.name)}</h2><small class="record-author">${creatorText(company.createdByName)}</small><span class="pill ${company.status}">${statusText(company.status)}</span><button class="text-button drawer-open-page" data-action="view-company" data-id="${company.id}">Abrir página completa →</button></div>
    <div class="drawer-body"><div class="drawer-facts"><div><span>CNPJ</span><strong>${escapeHtml(company.cnpj || 'Não informado')}</strong></div><div><span>COLABORADORES ATIVOS</span><strong>${activeCount}</strong></div><div><span>COLABORADORES DESLIGADOS</span><strong>${inactiveCount}</strong></div></div>${company.driveFolderId ? `<button class="button button-light" style="width:100%;margin-top:13px" data-action="open-drive-company" data-id="${escapeHtml(company.driveFolderId)}" data-value="${escapeHtml(company.driveFolderName || company.name)}" data-parent-id="${escapeHtml(company.driveParentFolderId || '')}" data-archive="${company.driveArchive ? 'true' : 'false'}">↗ Ver pasta no Drive</button>` : isAdmin ? '<button class="button button-light" style="width:100%;margin-top:13px" data-action="drive-info">↗ Consultar Drive</button>' : ''}
      <div class="section-tabs"><button class="${companyTab === 'active' ? 'active' : ''}" data-action="company-tab" data-value="active">Ativos (${activeCount})</button><button class="${companyTab === 'inactive' ? 'active' : ''}" data-action="company-tab" data-value="inactive">Desligados (${inactiveCount})</button></div>
      ${employees.map((employee) => `<div class="drawer-worker"><button class="worker-row" data-action="view-employee" data-id="${employee.id}"><span class="avatar" style="width:29px;height:29px;font-size:8px">${initials(employee.fullName)}</span><span><strong>${escapeHtml(employee.fullName)}</strong><small>${escapeHtml(employee.jobTitle || 'Atuação não informada')}</small></span><span class="worker-open-label">Completo →</span></button><button class="drawer-quick-button" data-action="quick-employee" data-id="${employee.id}">Rápido</button></div>`).join('') || '<div class="no-data"><strong>Nenhum colaborador nesta lista</strong></div>'}
      ${canManageRecords ? `<div class="action-stack"><button class="button ${company.status === 'active' ? 'button-danger' : 'button-primary'}" data-action="toggle-company-status" data-id="${company.id}">${company.status === 'active' ? 'Desligar empreiteira' : 'Reativar empreiteira'}</button></div>` : ''}<p class="hint">Ao desligar a empreiteira, todos os colaboradores ativos também são desligados. O histórico e os documentos são preservados.</p>
    </div></aside>`;
}

function renderDriveCompanyDrawer(companyFolderId) {
  const company = companiesForTable().find((item) => item.driveFolderId === companyFolderId);
  if (!company) return '';
  const employees = driveEmployeeDirectory.employees.filter((employee) => employee.companyFolderId === companyFolderId);
  const activeCount = employees.filter((employee) => employee.status === 'active').length;
  const inactiveCount = employees.filter((employee) => employee.status === 'inactive').length;
  const pjCount = employees.filter((employee) => employee.status === 'pj').length;
  const validity = contractorDriveValidityView(company);
  const directoryLoaded = driveEmployeeDirectory.loaded;
  const status = companyIgnored(company) ? 'Ignorada' : statusText(companyListStatus(company));
  const assignment = driveEmployeeDirectory.assignments.find((item) => item.companyFolderId === companyFolderId);
  const works = (assignment?.workFolders || []).filter((work) => Number(work.index) <= (Number(assignment.workCount) || 1));
  const workRows = works.map((work) => {
    const workers = employees.filter((employee) => Number(employee.workIndex) === Number(work.index));
    return `<div class="history-row"><i class="history-dot current"></i><span><strong>${escapeHtml(work.folderName || `Obra ${work.index}`)}</strong><small>${workers.filter((employee) => employee.status === 'active').length} ativos · ${workers.filter((employee) => employee.status === 'pj').length} PJ · ${workers.filter((employee) => employee.status === 'inactive').length} desligados</small></span></div>`;
  }).join('');
  return `<div class="scrim" data-action="close-overlay"></div><aside class="drawer narrow" role="dialog" aria-label="Prévia rápida da empreiteira do Drive"><div class="drawer-head"><div class="drawer-head-top"><span class="eyebrow">PRÉVIA RÁPIDA DA EMPREITEIRA</span><button class="close-button" data-action="close-overlay" aria-label="Fechar">×</button></div><span class="company-avatar" style="width:42px;height:42px;margin-top:17px">${initials(company.name)}</span><h2>${escapeHtml(company.name)}</h2><small class="record-author">Pasta sincronizada do Drive · somente consulta</small><span class="pill ${companyIgnored(company) ? 'inactive' : companyListStatus(company)}">${status}</span><button class="text-button drawer-open-page" data-action="open-drive-company" data-id="${escapeHtml(companyFolderId)}" data-value="${escapeHtml(company.driveFolderName || company.name)}" data-parent-id="${escapeHtml(company.driveParentFolderId || '')}" data-archive="${company.driveArchive ? 'true' : 'false'}">Abrir página completa →</button></div><div class="drawer-body"><div class="drawer-facts"><div><span>COLABORADORES ATIVOS</span><strong>${directoryLoaded ? activeCount : '…'}</strong></div><div><span>COLABORADORES DESLIGADOS</span><strong>${directoryLoaded ? inactiveCount : '…'}</strong></div><div><span>PJ</span><strong>${directoryLoaded ? pjCount : '…'}</strong></div><div><span>VALIDAÇÃO</span><strong><span class="pill ${validity.className}">${escapeHtml(validity.label)}</span></strong><small>${escapeHtml(validity.detail)}</small></div></div>${!directoryLoaded ? '<div class="no-data"><strong>Carregando colaboradores e obras…</strong></div>' : works.length ? `<div class="drawer-section-title"><div><h3>Obras</h3><small>${works.length} obra(s) configurada(s)</small></div></div><div class="history">${workRows}</div>` : '<div class="no-data"><strong>Obras ainda não configuradas</strong><small>Os administradores e gestores podem configurar esta empreiteira.</small></div>'}${driveFolderLink(companyFolderId, '↗ Abrir pasta no Drive', 'button button-light')}<p class="hint">Os dados são consultados no Drive. O sistema não altera arquivos.</p></div></aside>`;
}

function renderWorks() {
  const folders = [...(driveWorksDirectory.folders || [])].sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
  const archivedFolders = [...(driveWorksDirectory.archivedFolders || [])].sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
  const ignoredIds = new Set(driveWorksDirectory.ignoredFolderIds || []);
  const activeFolders = folders.filter((folder) => !ignoredIds.has(folder.id));
  const inactiveFolders = archivedFolders.filter((folder) => !ignoredIds.has(folder.id));
  const ignoredFolders = [...folders.map((folder) => ({ ...folder, archived: false })), ...archivedFolders.map((folder) => ({ ...folder, archived: true }))].filter((folder) => ignoredIds.has(folder.id));
  const activeCount = driveWorksLoaded ? activeFolders.length : 0;
  const inactiveCount = driveWorksLoaded ? inactiveFolders.length : 0;
  const ignoredCount = driveWorksLoaded ? ignoredFolders.length : 0;
  const visibleFolders = driveWorksTab === 'active' ? activeFolders : driveWorksTab === 'inactive' ? inactiveFolders : ignoredFolders;
  const filtered = visibleFolders.filter((folder) => folder.name.toLocaleLowerCase('pt-BR').includes(driveWorksSearch.toLocaleLowerCase('pt-BR')));
  const isWorkConfigured = (folder) => {
    const count = Math.max(1, Math.min(4, Number(folder.workCount) || 1));
    const configured = new Map((folder.workFolders || []).map((item) => [Number(item.index), item]));
    return Array.from({ length: count }, (_, index) => index + 1).every((index) => {
      const work = configured.get(index);
      return Boolean(work?.folderId && work?.reportFolderId);
    });
  };
  const rows = driveWorksError
    ? `<tr><td colspan="4"><div class="no-data"><strong>Não foi possível carregar as obras do Drive</strong><small>${escapeHtml(driveWorksError)}</small><button class="button button-light" type="button" data-action="reload-drive-works">Tentar novamente</button></div></td></tr>`
    : (driveWorksLoading || !driveWorksLoaded)
      ? '<tr><td colspan="4"><div class="no-data"><strong>Carregando obras do Drive…</strong><small>Consultando as pastas compartilhadas.</small></div></td></tr>'
      : filtered.length
        ? filtered.map((folder) => { const configured = isWorkConfigured(folder); return `<tr class="click-row" data-action="open-drive-work-folder" data-id="${escapeHtml(folder.id)}" data-value="${escapeHtml(folder.name)}" data-archive="${Boolean(folder.archived ?? (driveWorksTab === 'inactive'))}" tabindex="0" role="link" aria-label="Abrir obra ${escapeHtml(folder.name)}"><td><span class="company-avatar">${initials(folder.name)}</span><strong>${escapeHtml(folder.name)}</strong><small class="record-author">Pasta sincronizada do Drive · somente consulta</small></td><td>Google Drive</td><td><div class="access-options"><button class="row-access-button quick" data-action="open-drive-work-folder" data-id="${escapeHtml(folder.id)}" data-value="${escapeHtml(folder.name)}" data-archive="${Boolean(folder.archived ?? (driveWorksTab === 'inactive'))}">Ver pasta</button>${folder.webViewLink ? `<a class="row-access-button full" href="${escapeHtml(folder.webViewLink)}" target="_blank" rel="noopener noreferrer" onclick="event.stopPropagation()">Abrir no Drive</a>` : '<span class="settings-note">Link indisponível</span>'}</div></td><td><span class="pill ${configured ? 'active' : 'inactive'}">${configured ? 'Configurada' : 'Não configurado'}</span></td></tr>`; }).join('')
        : `<tr><td colspan="4"><div class="no-data"><strong>${driveWorksSearch ? 'Nenhuma obra encontrada' : driveWorksTab === 'ignored' ? 'Nenhuma obra ignorada' : driveWorksTab === 'inactive' ? 'Nenhuma obra desligada encontrada' : 'Nenhuma pasta de obra encontrada'}</strong><small>${driveWorksSearch ? 'Ajuste o termo da busca.' : driveWorksTab === 'ignored' ? 'Nenhuma obra foi marcada como ignorada.' : driveWorksTab === 'inactive' ? driveWorksDirectory.archiveRoot ? 'Não há pastas dentro de “ENCERRADA - ASSESSORIA”.' : 'A pasta “ENCERRADA - ASSESSORIA” não foi encontrada no Drive.' : 'Não há pastas dentro de “OBRAS - ASSESSORIA”.'}</small></div></td></tr>`;
  return `<div class="page-lead"><p>Pastas de obras sincronizadas do Drive, somente para consulta.</p><button class="button button-light" type="button" data-action="reload-drive-works" ${driveWorksLoading ? 'disabled' : ''}>Atualizar lista</button></div><div class="toolbar surface"><label class="search"><span>⌕</span><input data-filter="works-search" value="${escapeHtml(driveWorksSearch)}" placeholder="Buscar obra…"></label><span class="results-count">${driveWorksLoaded ? `${filtered.length} obras` : '…'}</span></div><div class="section-tabs company-status-tabs" role="group" aria-label="Filtrar obras por situação"><button type="button" class="${driveWorksTab === 'active' ? 'active' : ''}" data-action="drive-works-status-filter" data-value="active" aria-pressed="${driveWorksTab === 'active'}">Ligadas (${activeCount})</button><button type="button" class="${driveWorksTab === 'inactive' ? 'active' : ''}" data-action="drive-works-status-filter" data-value="inactive" aria-pressed="${driveWorksTab === 'inactive'}">Desligadas (${inactiveCount})</button><button type="button" class="${driveWorksTab === 'ignored' ? 'active' : ''}" data-action="drive-works-status-filter" data-value="ignored" aria-pressed="${driveWorksTab === 'ignored'}">Ignoradas (${ignoredCount})</button></div><div class="surface table-wrap"><table><thead><tr><th>OBRA</th><th>ORIGEM</th><th>PASTA DRIVE</th><th>VALIDAÇÃO</th></tr></thead><tbody>${rows}</tbody></table></div>`;
}

function renderDriveWorkPage() {
  const collator = new Intl.Collator('pt-BR', { numeric: true, sensitivity: 'base' });
  const folders = (driveWorkView.entries || []).filter((entry) => entry.mimeType === 'application/vnd.google-apps.folder')
    .sort((a, b) => collator.compare(a.name || '', b.name || ''));
  const files = (driveWorkView.entries || []).filter((entry) => entry.mimeType !== 'application/vnd.google-apps.folder')
    .sort((a, b) => collator.compare(a.name || '', b.name || ''));
  const content = driveWorkView.loading
    ? '<div class="no-data"><strong>Carregando conteúdo da obra…</strong></div>'
    : driveWorkView.error
      ? `<div class="no-data"><strong>Não foi possível carregar esta obra</strong><small>${escapeHtml(driveWorkView.error)}</small><button class="button button-light" data-action="reload-drive-work-content">Tentar novamente</button></div>`
      : `<div class="record-people">${folders.map((folder) => `<article class="record-person"><div class="record-person-main"><span class="avatar">▰</span><span class="record-person-copy"><strong>${escapeHtml(folder.name || 'Pasta sem nome')}</strong><small>Pasta do Drive · somente consulta${folder.modifiedTime ? ` · Atualizada ${escapeHtml(new Date(folder.modifiedTime).toLocaleDateString('pt-BR'))}` : ''}</small></span></div><div class="access-options"><button class="row-access-button full" data-action="open-drive-work-subfolder" data-id="${escapeHtml(folder.id)}" data-value="${escapeHtml(folder.name || 'Pasta')}">Ver pasta</button>${driveFolderLink(folder.id, 'Abrir no Drive', 'row-access-button full')}</div></article>`).join('')}${files.map((file) => `<article class="record-person"><div class="record-person-main"><span class="avatar">▤</span><span class="record-person-copy"><strong>${escapeHtml(file.name || 'Arquivo sem nome')}</strong><small>${escapeHtml(file.mimeType || 'Arquivo')}${file.modifiedTime ? ` · Atualizado ${escapeHtml(new Date(file.modifiedTime).toLocaleDateString('pt-BR'))}` : ''}</small></span></div><div class="access-options">${file.webViewLink ? `<a class="row-access-button full" href="${escapeHtml(file.webViewLink)}" target="_blank" rel="noopener noreferrer">Abrir arquivo no Drive</a>` : '<span class="settings-note">Sem link disponível</span>'}</div></article>`).join('')}${!folders.length && !files.length ? '<div class="no-data"><strong>Nenhuma pasta ou arquivo nesta obra</strong></div>' : ''}</div>`;
  const path = [...driveWorkView.folderTrail.slice(1).map((item) => item.name), ...(driveWorkView.folderId === driveWorkView.workRootId ? [] : [driveWorkView.folderName])].filter(Boolean).join(' / ');
  return `<div class="record-page"><div class="record-toolbar"><button class="button button-light" data-action="close-drive-work-page">← Voltar para obras</button>${driveFolderLink(driveWorkView.folderId, '↗ Abrir esta pasta no Drive', 'button button-light')}<span class="pill active">Drive · somente leitura</span></div><section class="surface record-hero"><span class="company-avatar record-avatar">${initials(driveWorkView.workName)}</span><div class="record-identity"><span class="eyebrow">OBRA DO DRIVE</span><h2>${escapeHtml(driveWorkView.workName)}</h2><p>${escapeHtml(path || driveWorkView.workName)} · pasta compartilhada</p><small class="record-author">Conteúdo exibido para consulta. O Drive não será alterado.</small><span class="pill ${driveWorkView.ignored ? 'inactive' : driveWorkView.archived ? 'inactive' : 'active'}">${driveWorkView.ignored ? 'Ignorada' : driveWorkView.archived ? 'Desligada' : 'Ligada'}</span></div>${canManageRecords && driveWorkView.folderId === driveWorkView.workRootId ? '<button class="button button-primary drive-config-button" data-action="configure-drive-work">Configurar obra</button>' : ''}</section><div class="record-stat-grid"><article class="surface record-stat"><span>PASTAS NESTA ETAPA</span><strong>${folders.length}</strong></article><article class="surface record-stat"><span>ARQUIVOS NESTA PASTA</span><strong>${files.length}</strong></article><article class="surface record-stat"><span>ORIGEM</span><strong>Google Drive</strong></article></div><section class="surface record-section"><div class="section-heading"><div><h2>Conteúdo da obra</h2><p>Abra as pastas para continuar navegando ou visualize os arquivos disponíveis.</p></div>${driveWorkView.folderId !== driveWorkView.workRootId ? '<button class="button button-light" data-action="back-drive-work-subfolder">← Voltar uma pasta</button>' : ''}</div>${content}</section></div>`;
}

function renderDriveWorkConfigPage() {
  const workCards = Array.from({ length: Number(driveWorkView.workCount) || 1 }, (_, offset) => {
    const index = offset + 1;
    const selected = driveWorkView.workFolders?.find((item) => Number(item.index) === index);
    return `<article class="drive-assignment-item drive-work-config"><span>OBRA ${index}</span><strong>${escapeHtml(selected?.folderName || 'Pasta raiz não selecionada')}</strong><div class="section-heading-actions"><button class="button button-light" type="button" data-action="assign-drive-subwork-current-folder" data-index="${index}" ${driveWorkView.loading ? 'disabled' : ''}>Usar pasta atual como raiz</button>${selected?.folderId ? `${driveFolderLink(selected.folderId, 'Abrir pasta raiz', 'button button-light')}<button class="button button-danger button-small" type="button" data-action="clear-drive-subwork-folder" data-index="${index}">Remover raiz</button>` : ''}</div><div class="drive-work-report-folder"><span>Pasta de relatórios</span><strong>${escapeHtml(selected?.reportFolderName || (selected?.folderId ? 'Pasta não selecionada' : 'Selecione primeiro a pasta raiz'))}</strong><div class="section-heading-actions"><button class="button button-light" type="button" data-action="assign-drive-report-current-folder" data-index="${index}" ${driveWorkView.loading || !selected?.folderId ? 'disabled' : ''}>Usar pasta atual para relatórios</button>${selected?.reportFolderId ? `${driveFolderLink(selected.reportFolderId, 'Abrir pasta de relatórios', 'button button-light')}<button class="button button-danger button-small" type="button" data-action="clear-drive-report-folder" data-index="${index}">Remover seleção</button>` : ''}</div></div></article>`;
  }).join('');
  const entries = (driveWorkView.entries || []).filter((item) => item.mimeType === 'application/vnd.google-apps.folder').sort((a, b) => new Intl.Collator('pt-BR', { numeric: true, sensitivity: 'base' }).compare(a.name || '', b.name || ''));
  const currentPath = [...driveWorkView.folderTrail.map((item) => item.name), ...(driveWorkView.folderId === driveWorkView.workRootId ? [] : [driveWorkView.folderName])].filter(Boolean).join(' / ');
  const browserContent = driveWorkView.loading ? '<div class="no-data"><strong>Carregando pastas do Drive…</strong></div>'
    : driveWorkView.error ? `<div class="no-data"><strong>Não foi possível carregar as pastas</strong><small>${escapeHtml(driveWorkView.error)}</small><button class="button button-light" type="button" data-action="reload-drive-work-content">Tentar novamente</button></div>`
      : `<div class="record-people">${entries.map((folder) => `<article class="record-person"><div class="record-person-main"><span class="avatar">▰</span><span class="record-person-copy"><strong>${escapeHtml(folder.name || 'Pasta sem nome')}</strong><small>Pasta do Drive · somente consulta</small></span></div><button class="row-access-button full" type="button" data-action="open-drive-work-subfolder" data-id="${escapeHtml(folder.id)}" data-value="${escapeHtml(folder.name || 'Pasta')}">Abrir pasta</button></article>`).join('') || '<div class="no-data"><strong>Nenhuma subpasta encontrada</strong></div>'}</div>`;
  return `<div class="record-page"><div class="record-toolbar"><button class="button button-light" type="button" data-action="close-drive-work-config">← Voltar para obra</button>${driveFolderLink(driveWorkView.workRootId, '↗ Abrir esta pasta no Drive', 'button button-light')}<span class="pill active">Configuração · administrador e gestor</span></div><section class="surface record-hero"><span class="company-avatar record-avatar">${initials(driveWorkView.workName)}</span><div class="record-identity"><span class="eyebrow">CONFIGURAR OBRA</span><h2>${escapeHtml(driveWorkView.workName)}</h2><p>Configure as opções desta obra. As alterações ficam disponíveis para toda a equipe.</p><small class="record-author">O Drive será consultado, sem alterar arquivos.</small></div></section><section class="surface record-section drive-folder-assignment"><div class="section-heading"><div><h2>Quantidade de obras</h2><p>Defina quantas obras estão configuradas nesta pasta.</p></div><span class="pill active">De 1 a 4 obras</span></div><div class="section-tabs drive-work-count" role="group" aria-label="Quantidade de obras nesta pasta">${[1, 2, 3, 4].map((count) => `<button type="button" class="${Number(driveWorkView.workCount) === count ? 'active' : ''}" data-action="set-drive-record-work-count" data-value="${count}" aria-pressed="${Number(driveWorkView.workCount) === count}">${count} ${count === 1 ? 'obra' : 'obras'}</button>`).join('')}</div><p class="settings-note drive-current-path">Pasta atual no Drive: <strong>${escapeHtml(currentPath || driveWorkView.workName)}</strong></p><div class="drive-assignment-grid">${workCards}</div></section><section class="surface record-section"><div class="section-heading"><div><h2>Pastas do Drive</h2><p>Selecione a pasta raiz e, depois, navegue dentro dela até a pasta de relatórios.</p></div>${driveWorkView.folderTrail.length ? '<button class="button button-light" type="button" data-action="back-drive-work-subfolder">← Voltar uma pasta</button>' : ''}</div>${browserContent}</section><section class="surface record-section ignore-company-section"><div><h2>Ignorar obra</h2><p>Quando ativada, a obra fica na aba “Ignoradas” e deixa de aparecer entre as obras ligadas ou desligadas.</p></div>${renderIgnoreWorkSwitch(driveWorkView.ignored)}</section></div>`;
}

async function loadDriveWorkContents(folderId = driveWorkView.folderId) {
  if (!folderId || !driveWorkView.workRootId) return;
  driveWorkView.loading = true;
  driveWorkView.error = '';
  driveWorkView.entries = [];
  if (page === 'drive-work-detail' || page === 'drive-work-config') render();
  try {
    const result = await apiRequest(`/drive/files?folderId=${encodeURIComponent(folderId)}&workRootId=${encodeURIComponent(driveWorkView.workRootId)}`);
    if (!['drive-work-detail', 'drive-work-config'].includes(page) || driveWorkView.folderId !== folderId) return;
    driveWorkView.entries = Array.isArray(result.files) ? result.files : [];
  } catch (error) {
    if (['drive-work-detail', 'drive-work-config'].includes(page) && driveWorkView.folderId === folderId) driveWorkView.error = error.message || 'Falha ao consultar esta pasta.';
  } finally {
    if (['drive-work-detail', 'drive-work-config'].includes(page) && driveWorkView.folderId === folderId) {
      driveWorkView.loading = false;
      render();
    }
  }
}

async function loadDriveWorks() {
  if (driveWorksLoading) return;
  driveWorksLoading = true;
  driveWorksError = '';
  if (page === 'works') render();
  try {
    driveWorksDirectory = await apiRequest('/drive/works');
    if (!Array.isArray(driveWorksDirectory?.folders) || !Array.isArray(driveWorksDirectory?.archivedFolders)) throw new Error('A API retornou as pastas em formato inesperado.');
    driveWorksLoaded = true;
    const workCount = document.querySelector('#nav-work-count');
    if (workCount) workCount.textContent = driveWorksDirectory.folders.length;
  } catch (error) {
    driveWorksError = error.message || 'Falha ao consultar as obras no Drive.';
  } finally {
    driveWorksLoading = false;
    if (page === 'works' || page === 'technical' || page === 'technical-create') render();
  }
}

function updateInspectionSubworkField(workFolderId) {
  const field = document.querySelector('[data-inspection-subwork-field]');
  if (!field) return;
  const selectedWork = (driveWorksDirectory.folders || []).find((work) => work.id === workFolderId);
  const count = Math.max(1, Number(selectedWork?.workCount) || 1);
  if (!selectedWork || count <= 1) {
    field.hidden = true;
    field.innerHTML = '';
    return;
  }
  const configured = Array.from({ length: count }, (_, offset) => {
    const index = offset + 1;
    const assignment = (selectedWork.workFolders || []).find((item) => Number(item.index) === index);
    return assignment?.folderId ? { index, name: assignment.folderName || `Obra ${index}` } : null;
  }).filter(Boolean);
  field.hidden = false;
  field.innerHTML = `<label class="field">Qual obra será inspecionada?<select name="subWorkIndex" required><option value="">${configured.length ? 'Selecione a obra correta' : 'Nenhuma obra interna configurada'}</option>${configured.map((work) => `<option value="${work.index}">Obra ${work.index} · ${escapeHtml(work.name)}</option>`).join('')}</select><small>${configured.length ? `Esta pasta contém ${count} obras. Selecione a correspondente à inspeção.` : 'Um administrador ou gestor precisa configurar as pastas internas desta obra.'}</small></label>`;
}

function renderInspectionReportsContent() {
  const reportsContent = inspectionReportsLoading
    ? '<div class="no-data"><strong>Carregando relatórios…</strong></div>'
    : inspectionReportsError
      ? `<div class="no-data"><strong>Não foi possível carregar os relatórios</strong><small>${escapeHtml(inspectionReportsError)}</small><button class="button button-light" type="button" data-action="reload-inspection-reports">Tentar novamente</button></div>`
      : inspectionReports.length
        ? `<div class="inspection-report-list">${inspectionReports.map((report) => `<article class="inspection-report-card"><div class="inspection-report-top"><div><span class="eyebrow">${formatDate(report.inspectedOn)} · Início ${escapeHtml(report.startTime)}</span><h3>${escapeHtml(report.title)}</h3></div><div class="inspection-report-actions"><span class="pill active">Registrado</span><button class="button button-light button-small" type="button" data-action="edit-inspection-report" data-id="${escapeHtml(report.id)}">Editar relatório</button></div></div><div class="inspection-report-meta"><span><small>OBRA</small><strong>${escapeHtml(report.workName)}</strong></span>${report.subWorkName ? `<span><small>OBRA / FRENTE</small><strong>${escapeHtml(report.subWorkName)}</strong></span>` : ''}${report.location ? `<span><small>TORRE / BLOCO / LOCAL</small><strong>${escapeHtml(report.location)}</strong></span>` : ''}${report.contractorName ? `<span><small>EMPREITEIRA (RELATÓRIO ANTERIOR)</small><strong>${escapeHtml(report.contractorName)}</strong></span>` : ''}<span><small>RESPONSÁVEL</small><strong>${escapeHtml(report.responsibleName)}</strong></span>${report.stages?.length ? `<span><small>ETAPAS EM ANDAMENTO</small><strong>${escapeHtml(report.stages.join(' · '))}</strong></span>` : ''}</div><p>${escapeHtml(report.description)}</p>${report.observations ? `<div class="inspection-observations"><strong>Observações</strong><p>${escapeHtml(report.observations)}</p></div>` : ''}</article>`).join('')}</div>`
        : '<div class="no-data"><strong>Nenhum relatório cadastrado</strong><small>Clique em “Adicionar relatório” para começar.</small></div>';
  return reportsContent;
}

function renderInspectionStageFields(selectedStages = []) {
  const knownStages = [...INSPECTION_STAGE_OPTIONS, ...selectedStages.filter((stage) => !INSPECTION_STAGE_OPTIONS.includes(stage))];
  return `<fieldset class="inspection-stages-field"><legend>Etapas em andamento <span aria-hidden="true">*</span></legend><p>Toque para marcar todas as etapas em andamento na obra.</p><div class="inspection-stage-options" role="group" aria-label="Etapas em andamento">${knownStages.map((stage) => `<button class="inspection-stage-chip ${selectedStages.includes(stage) ? 'selected' : ''}" type="button" data-action="toggle-inspection-stage" data-stage="${escapeHtml(stage)}" aria-pressed="${selectedStages.includes(stage)}">${escapeHtml(stage)}</button>`).join('')}</div><button class="inspection-add-stage" type="button" data-action="show-inspection-stage-input">＋ Adicionar outra etapa</button><div class="inspection-custom-stage" data-inspection-custom-stage hidden><label class="field">Adicionar outra fase<input name="customInspectionStage" maxlength="100" placeholder="Digite a fase da obra"></label><button class="button button-light button-small" type="button" data-action="save-inspection-stage">Salvar etapa</button></div></fieldset>`;
}

function renderTechnicalArea() {
  return '<div class="technical-page"><section class="surface record-section inspection-history-section"><div class="section-heading"><div><h2>Relatórios registrados</h2><p>' + inspectionReports.length + ' relatório(s) no histórico.</p></div><div class="section-heading-actions"><button class="button button-light" type="button" data-action="reload-inspection-reports">Atualizar</button><button class="button button-primary" type="button" data-page="technical-create">＋ Adicionar relatório</button></div></div>' + renderInspectionReportsContent() + '</section></div>';
}

function renderInspectionReportForm() {
  const editingReport = inspectionReports.find((report) => report.id === editingInspectionReportId) || null;
  const localTime = new Date().toTimeString().slice(0, 5);
  const activeWorks = [...(driveWorksDirectory.folders || [])].sort((a, b) => new Intl.Collator('pt-BR', { numeric: true, sensitivity: 'base' }).compare(a.name || '', b.name || ''));
  const worksHelp = driveWorksError
    ? `Não foi possível carregar as obras do Drive. <button class="text-button" type="button" data-action="reload-drive-works">Tentar novamente</button>`
    : driveWorksLoading || !driveWorksLoaded ? 'Carregando as obras ligadas do Drive…'
      : activeWorks.length ? `${activeWorks.length} obra(s) ligada(s) disponível(is).`
        : 'Nenhuma obra ligada foi encontrada no Drive.';
  const workOptions = driveWorksError || !driveWorksLoaded || !activeWorks.length
    ? `<option value="">${driveWorksError ? 'Falha ao carregar as obras' : driveWorksLoading || !driveWorksLoaded ? 'Carregando obras…' : 'Nenhuma obra ligada encontrada'}</option>`
    : `<option value="" ${editingReport ? '' : 'selected'}>Selecione a obra</option>${activeWorks.map((work) => `<option value="${escapeHtml(work.id)}" ${editingReport?.workFolderId === work.id ? 'selected' : ''}>${escapeHtml(work.name)}</option>`).join('')}`;
  const editingWork = activeWorks.find((work) => work.id === editingReport?.workFolderId);
  const editingWorkCount = Math.max(1, Number(editingWork?.workCount) || 1);
  const editingSubworkField = editingReport && editingWorkCount > 1
    ? `<div class="inspection-subwork-field" data-inspection-subwork-field><label class="field">Qual obra será inspecionada?<select name="subWorkIndex" required><option value="">Selecione a obra correta</option>${(editingWork.workFolders || []).map((work) => `<option value="${work.index}" ${work.folderId === editingReport.subWorkFolderId ? 'selected' : ''}>Obra ${work.index} · ${escapeHtml(work.folderName || `Obra ${work.index}`)}</option>`).join('')}</select><small>Esta pasta contém ${editingWorkCount} obras. Selecione a correspondente à inspeção.</small></label></div>`
    : '<div class="inspection-subwork-field" data-inspection-subwork-field hidden></div>';
  return `<div class="technical-page"><div class="page-lead"><p>${editingReport ? 'Atualize os dados deste relatório.' : 'Preencha os dados principais da inspeção.'}</p><button class="button button-light" type="button" data-page="technical">← Voltar para relatórios</button></div><section class="surface record-section inspection-create-section"><div class="section-heading"><div><h2>${editingReport ? 'Editar relatório' : 'Novo relatório'}</h2><p>${editingReport ? 'Revise as informações e salve as alterações.' : 'Registre os dados principais da inspeção.'}</p></div></div><form class="inspection-form" data-form="inspection-report"><label class="field">Título do relatório<input name="title" maxlength="160" value="${escapeHtml(editingReport?.title || '')}" required placeholder="Ex.: Inspeção de segurança semanal"></label><label class="field">Técnico responsável pela inspeção<input name="responsibleName" maxlength="160" value="${escapeHtml(editingReport?.responsibleName || loggedInUser?.fullName || '')}" required placeholder="Nome do técnico responsável"></label><label class="field">Obra<select name="workFolderId" data-inspection-work required ${driveWorksLoading || !driveWorksLoaded || !activeWorks.length ? 'disabled' : ''}>${workOptions}</select><small>${worksHelp}</small></label>${editingSubworkField}<label class="field">Torre / Bloco / Local<input name="location" maxlength="200" value="${escapeHtml(editingReport?.location || '')}" placeholder="Descrição do local inspecionado"><small>Opcional</small></label>${renderInspectionStageFields(editingReport?.stages || [])}<label class="field">Data da inspeção<input name="inspectedOn" type="date" value="${escapeHtml(editingReport?.inspectedOn || todayISO())}" required></label><label class="field">Horário de início<input name="startTime" type="time" value="${escapeHtml(editingReport?.startTime || localTime)}" required></label><label class="field">Descrição da inspeção<textarea name="description" maxlength="10000" rows="4" required placeholder="Descreva o que foi inspecionado e o resultado geral">${escapeHtml(editingReport?.description || '')}</textarea></label><label class="field">Observações e ações necessárias <small>opcional</small><textarea name="observations" maxlength="10000" rows="3" placeholder="Registre pendências, responsáveis ou prazos">${escapeHtml(editingReport?.observations || '')}</textarea></label><div class="inspection-form-actions"><button class="button button-primary" type="submit" ${driveWorksLoading || !driveWorksLoaded || !activeWorks.length ? 'disabled' : ''}>${editingReport ? 'Salvar alterações' : 'Iniciar Inspeção'}</button>${editingReport ? `<button class="button button-danger" type="button" data-action="delete-inspection-report" data-id="${escapeHtml(editingReport.id)}">Excluir relatório</button>` : ''}</div></form></section></div>`;
}


async function loadInspectionReports() {
  if (inspectionReportsLoading) return;
  inspectionReportsLoading = true;
  inspectionReportsError = '';
  if (page === 'technical') render();
  try {
    const reports = await apiRequest('/inspection-reports');
    if (!Array.isArray(reports)) throw new Error('A API retornou os relatórios em formato inesperado.');
    inspectionReports = reports;
    inspectionReportsLoaded = true;
  } catch (error) {
    inspectionReportsError = error.message;
  } finally {
    inspectionReportsLoading = false;
    if (page === 'technical') render();
  }
}

async function createInspectionReport(values, form) {
  const submitButton = form.querySelector('[type="submit"]');
  const isEditing = Boolean(editingInspectionReportId);
  const stages = [...form.querySelectorAll('[data-action="toggle-inspection-stage"][aria-pressed="true"]')].map((stage) => stage.dataset.stage);
  if (!stages.length) { showToast('Selecione pelo menos uma etapa em andamento.'); return; }
  const payload = { ...values, stages };
  delete payload.customInspectionStage;
  if (submitButton) { submitButton.disabled = true; submitButton.textContent = isEditing ? 'Salvando…' : 'Iniciando…'; }
  try {
    const report = await apiRequest(isEditing ? `/inspection-reports/${encodeURIComponent(editingInspectionReportId)}` : '/inspection-reports', { method: isEditing ? 'PATCH' : 'POST', body: payload });
    inspectionReports = (isEditing ? inspectionReports.map((item) => item.id === report.id ? report : item) : [report, ...inspectionReports]).sort((a, b) => String(b.inspectedOn).localeCompare(String(a.inspectedOn)));
    inspectionReportsLoaded = true;
    editingInspectionReportId = null;
    page = 'technical';
    render();
    showToast(isEditing ? 'Relatório atualizado.' : 'Relatório de inspeção salvo.');
  } catch (error) {
    reportApiError(error);
    if (submitButton?.isConnected) { submitButton.disabled = false; submitButton.textContent = isEditing ? 'Salvar alterações' : 'Iniciar Inspeção'; }
  }
}

async function deleteInspectionReport(reportId) {
  const report = inspectionReports.find((item) => item.id === reportId);
  if (!report) { showToast('Este relatório não está mais disponível. Atualize a lista e tente novamente.'); return; }
  if (!window.confirm(`Excluir o relatório “${report.title}”? Esta ação não pode ser desfeita.`)) return;
  try {
    await apiRequest(`/inspection-reports/${encodeURIComponent(reportId)}`, { method: 'DELETE' });
    inspectionReports = inspectionReports.filter((item) => item.id !== reportId);
    editingInspectionReportId = null;
    page = 'technical';
    render();
    showToast('Relatório excluído.');
  } catch (error) { reportApiError(error); }
}

function renderGmailSettingsPage() {
  const connection = '<div class="settings-group" id="gmail-connection-status"><h3>Conferindo conexão do Gmail…</h3><button class="button button-primary" data-action="connect-gmail">Conectar meu Gmail</button><button class="button button-light" data-action="disconnect-gmail" hidden>Desconectar meu Gmail</button><small>Os envios manuais usam a conta conectada pelo usuário atual.</small><p class="gmail-account-email" data-gmail-account-email hidden></p></div>';
  const testEmail = '<div class="settings-group"><h3>Testar envio</h3><small>Envie uma mensagem de teste pela sua conta Gmail. Isso não ativa os avisos automáticos.</small><label>Enviar teste para<input name="testRecipient" type="email" maxlength="254" placeholder="voce@empresa.com.br" required></label><button class="button button-light" type="button" data-action="send-gmail-test" disabled>Enviar e-mail de teste</button></div>';
  const notificationSettings = canManageNotifications ? `<form class="gmail-settings-form ${isAdmin ? 'admin' : 'manager'}" data-form="notifications">
        <div class="settings-group"><h3>Mensagem</h3><small>Adicione um ou mais endereços que receberão o resumo.</small><div class="recipient-fields" data-recipient-fields>${notificationRecipientFieldsMarkup()}</div><button class="button button-light" type="button" data-action="add-recipient">＋ Adicionar destinatário</button><label>Assunto<input name="subject" value="${escapeHtml(data.notifications.subject)}"></label><label>Mensagem de abertura<textarea name="intro" rows="4">${escapeHtml(data.notifications.intro)}</textarea></label></div>
        ${isAdmin ? `<div class="settings-group"><h3>Quando avisar</h3><label>Antecedência<select name="daysBefore"><option value="7" ${Number(data.notifications.daysBefore) === 7 ? 'selected' : ''}>7 dias antes</option><option value="14" ${Number(data.notifications.daysBefore) === 14 ? 'selected' : ''}>14 dias antes</option><option value="30" ${Number(data.notifications.daysBefore) === 30 ? 'selected' : ''}>30 dias antes</option><option value="60" ${Number(data.notifications.daysBefore) === 60 ? 'selected' : ''}>60 dias antes</option><option value="90" ${Number(data.notifications.daysBefore) === 90 ? 'selected' : ''}>90 dias antes</option></select></label><label>Frequência do resumo<select name="frequency"><option value="daily" ${data.notifications.frequency === 'daily' ? 'selected' : ''}>Diária</option><option value="weekly" ${data.notifications.frequency === 'weekly' ? 'selected' : ''}>Semanal</option></select></label><label class="send-time-field">Horário do envio<input name="sendTime" type="time" step="60" value="${escapeHtml(data.notifications.sendTime || '09:00')}" required><small>Horário de Brasília (GMT−3).</small></label><fieldset class="notification-days-setting"><legend>Dias sem envio</legend><p>Marque os dias em que não deseja receber o resumo automático.</p><div class="notification-day-markers" role="group" aria-label="Dias da semana sem envio">${notificationDayMarkersMarkup(data.notifications.disabledDays)}</div></fieldset><label class="accessibility-option"><span><strong>Ativar envio automático</strong><small>O cron enviará usando o Gmail do administrador que salvar esta configuração.</small></span><input type="checkbox" name="enabled" ${data.notifications.enabled ? 'checked' : ''}><span class="accessibility-switch" aria-hidden="true"></span></label><button class="button button-light" type="button" data-action="email-preview">Visualizar resumo</button></div>
        <p class="settings-note">O sistema verifica a cada 15 minutos e a Vercel pode aplicar até 15 minutos de variação. Por isso, o envio pode atrasar até cerca de 29 minutos em relação ao horário escolhido. Os dias bloqueados são respeitados; na frequência semanal, o resumo sai no primeiro dia permitido.</p>` : ''}
        <section class="surface gmail-manual-send"><div><h3>Resumo manual</h3><p>O envio manual usa os destinatários e as opções salvos acima, pela sua conta Gmail conectada.</p><small class="settings-note" data-summary-scan-status></small></div><button class="button button-primary" type="button" data-action="send-gmail-summary">Enviar resumo agora</button></section>
        <div class="gmail-settings-actions"><button class="button button-primary" type="submit">Salvar configurações</button></div>
      </form>` : `<section class="surface gmail-manual-send"><div><h3>Resumo manual</h3><p>O resumo será enviado aos destinatários configurados pela equipe, usando sua conta Gmail conectada.</p><small class="settings-note" data-summary-scan-status></small></div><button class="button button-primary" type="button" data-action="send-gmail-summary">Enviar resumo agora</button></section>`;
  return `<div class="gmail-settings-page">
    <div class="page-lead"><p>Conecte sua própria conta Gmail para os envios manuais. Os avisos automáticos usam a conta do administrador que ativou o agendamento.</p><button class="button button-light" type="button" data-page="settings">← Voltar para configurações</button></div>
    <section class="surface gmail-settings-card" aria-label="Configurações de avisos do Gmail">
      <div class="gmail-settings-heading"><span class="eyebrow" id="gmail-connection-label">GMAIL</span><h2>Avisos de vencimento</h2><p>Configure o resumo de documentos próximos do vencimento.</p></div>
      <div class="gmail-settings-status-grid">${connection}${testEmail}</div>
      ${notificationSettings}
    </section>
  </div>`;
}

function notificationDayMarkersMarkup(disabledDays = [0, 6]) {
  const days = [
    { value: 1, short: 'Seg', name: 'Segunda-feira' }, { value: 2, short: 'Ter', name: 'Terça-feira' },
    { value: 3, short: 'Qua', name: 'Quarta-feira' }, { value: 4, short: 'Qui', name: 'Quinta-feira' },
    { value: 5, short: 'Sex', name: 'Sexta-feira' }, { value: 6, short: 'Sáb', name: 'Sábado' },
    { value: 0, short: 'Dom', name: 'Domingo' },
  ];
  const blocked = Array.isArray(disabledDays) ? disabledDays.map(Number) : [0, 6];
  return days.map((day) => {
    const isBlocked = blocked.includes(day.value);
    return `<button class="notification-day-marker${isBlocked ? ' blocked' : ''}" type="button" data-action="toggle-notification-day" data-day="${day.value}" aria-pressed="${isBlocked}" aria-label="${day.name}: ${isBlocked ? 'sem envio' : 'envio permitido'}" title="${day.name}"><span>${day.short}</span><small>${isBlocked ? 'Sem envio' : 'Envia'}</small></button>`;
  }).join('');
}

function notificationRecipientValues(value = data.notifications.recipients) {
  const recipients = Array.isArray(value) ? value : String(value || '').split(/[;,\s]+/);
  const normalized = recipients.map((recipient) => String(recipient || '').trim()).filter(Boolean);
  return (normalized.length ? normalized : ['']).slice(0, 25);
}

function notificationRecipientFieldsMarkup(value = data.notifications.recipients) {
  return notificationRecipientValues(value).map((recipient, index) => `<div class="recipient-field"><label><span>Destinatário ${index + 1}</span><input name="recipient" type="email" maxlength="254" value="${escapeHtml(recipient)}" placeholder="equipe@empresa.com.br" ${isAdmin ? '' : 'disabled'}></label>${index ? '<button class="button button-danger recipient-remove" type="button" data-action="remove-recipient" aria-label="Remover destinatário">Remover</button>' : ''}</div>`).join('');
}

function addNotificationRecipient() {
  const container = document.querySelector('[data-recipient-fields]');
  if (!container) return;
  const fields = container.querySelectorAll('[name="recipient"]');
  if (fields.length >= 25) { showToast('É possível cadastrar até 25 destinatários.'); return; }
  const index = fields.length + 1;
  const field = document.createElement('div');
  field.className = 'recipient-field';
  field.innerHTML = `<label><span>Destinatário ${index}</span><input name="recipient" type="email" maxlength="254" placeholder="equipe@empresa.com.br" ${isAdmin ? '' : 'disabled'}></label><button class="button button-danger recipient-remove" type="button" data-action="remove-recipient" aria-label="Remover destinatário">Remover</button>`;
  container.append(field);
  field.querySelector('input')?.focus();
}

function removeNotificationRecipient(button) {
  const container = button.closest('[data-recipient-fields]');
  const field = button.closest('.recipient-field');
  if (!container || !field) return;
  field.remove();
  [...container.querySelectorAll('.recipient-field')].forEach((row, index) => {
    const label = row.querySelector('label span');
    if (label) label.textContent = `Destinatário ${index + 1}`;
  });
}

function renderAccessibilityModal() {
  const option = (key, title, description) => `<label class="accessibility-option"><span><strong>${title}</strong><small>${description}</small></span><input type="checkbox" data-accessibility="${key}" ${accessibilityPreferences[key] ? 'checked' : ''}><span class="accessibility-switch" aria-hidden="true"></span></label>`;
  const textSizeLabels = ['Muito pequeno', 'Pequeno', 'Padrão', 'Grande', 'Muito grande'];
  const textSize = Math.min(4, Math.max(0, accessibilityPreferences.textSize));
  return `<div class="scrim" data-action="close-overlay"></div><section class="modal-surface"><div class="modal-box accessibility-modal" role="dialog" aria-modal="true" aria-labelledby="accessibility-title"><div class="drawer-head"><div class="drawer-head-top"><span class="eyebrow">PREFERÊNCIAS</span><button class="close-button" type="button" data-action="close-overlay" aria-label="Fechar">×</button></div><h2 id="accessibility-title">Configurações e acessibilidade</h2><p>Ajuste a visualização para facilitar o uso do sistema.</p></div><div class="drawer-body"><div class="accessibility-options"><label class="accessibility-option"><span><strong>Tema da interface</strong><small>Escolha entre o tema claro e o escuro.</small></span><select class="accessibility-theme-select" data-accessibility-theme aria-label="Tema da interface"><option value="light" ${accessibilityPreferences.darkTheme ? '' : 'selected'}>Claro</option><option value="dark" ${accessibilityPreferences.darkTheme ? 'selected' : ''}>Escuro</option></select></label><div class="accessibility-option accessibility-text-size"><div class="accessibility-text-size-heading"><strong>Tamanho do texto</strong><output data-text-size-label for="accessibility-text-size">${textSizeLabels[textSize]}</output></div><input id="accessibility-text-size" type="range" min="0" max="4" step="1" value="${textSize}" data-text-size aria-label="Tamanho do texto" aria-valuetext="${textSizeLabels[textSize]}"><div class="accessibility-text-size-labels" aria-hidden="true">${textSizeLabels.map((label) => `<span>${label}</span>`).join('')}</div></div>${option('highContrast', 'Alto contraste', 'Reforça o contraste entre textos, bordas e fundo.')}${option('reducedMotion', 'Reduzir animações', 'Diminui movimentos e transições na interface.')}</div><p class="settings-note">Suas preferências ficam salvas neste navegador.</p><button class="button button-light" type="button" data-action="reset-accessibility">Restaurar padrão</button></div></div></section>`;
}

function renderEmailPreview() {
  const form = document.querySelector('[data-form="notifications"]');
  const daysBefore = Number(form?.elements.daysBefore?.value || data.notifications.daysBefore) || 60;
  const subject = form?.elements.subject?.value.trim() || data.notifications.subject;
  const intro = form?.elements.intro?.value.trim() || data.notifications.intro;
  const recipients = form
    ? [...form.querySelectorAll('[name="recipient"]')].map((input) => input.value.trim()).filter(Boolean)
    : (Array.isArray(data.notifications.recipients) ? data.notifications.recipients : String(data.notifications.recipients || '').split(/[;,\s]+/).filter(Boolean));
  const internalDocuments = getPendingDocuments(daysBefore).map((document) => ({ ...document }));
  const driveDocuments = scannedDriveDocumentsForSummary(daysBefore);
  const pending = [...internalDocuments, ...driveDocuments].sort((a, b) => a.expiresOn.localeCompare(b.expiresOn));
  const scanState = manualSummaryScanState();
  const scanNotice = driveConnected && !scanState.ready
    ? `<p class="email-preview-scan-note">${escapeHtml(scanState.message)}${driveEmployeeDirectory.validityLoading || driveEmployeeDirectory.loading ? ' Os documentos do Drive podem ainda não aparecer nesta prévia.' : ''}</p>`
    : '';
  return `<div class="scrim" data-action="close-overlay"></div><section class="modal-surface"><div class="modal-box email-preview-modal" role="dialog" aria-label="Prévia do e-mail"><div class="drawer-head"><div class="drawer-head-top"><span class="eyebrow">PRÉVIA DO E-MAIL</span><button class="close-button" data-action="close-overlay">×</button></div><h2>${escapeHtml(subject)}</h2><p>Para: ${escapeHtml(recipients.join(', ') || 'destinatários não configurados')}</p></div><div class="drawer-body"><p class="email-preview-intro">${escapeHtml(intro).replaceAll('\n', '<br>')}</p><p class="email-preview-count">${pending.length} documento(s) precisam de acompanhamento nos próximos ${daysBefore} dias.</p>${scanNotice}<div class="table-wrap surface email-preview-table"><table><thead><tr><th>COLABORADOR</th><th>EMPREITEIRA</th><th>OBRA</th><th>DOCUMENTO</th><th>VENCIMENTO</th></tr></thead><tbody>${pending.map((document) => `<tr><td>${escapeHtml(document.employee)}</td><td>${escapeHtml(document.company)}</td><td>${escapeHtml(document.work || '—')}</td><td>${escapeHtml(document.document)}</td><td>${formatDate(document.expiresOn)}</td></tr>`).join('') || '<tr><td colspan="5">Sem documentos pendentes no período.</td></tr>'}</tbody></table></div><p class="settings-note">Prévia demonstrativa do conteúdo; nenhum e-mail foi enviado.</p></div></div></section>`;
}

function renderDriveInfo() {
  const folderId = drawer?.folderId || 'root';
  const folderName = drawer?.folderName || 'Meu Drive';
  return `<div class="scrim" data-action="close-overlay"></div><section class="modal-surface"><div class="modal-box drive-browser" role="dialog" aria-label="Google Drive somente leitura"><div class="drawer-head"><div class="drawer-head-top"><span class="eyebrow">SOMENTE LEITURA</span><button class="close-button" data-action="close-overlay">×</button></div><h2>Google Drive</h2><p>Consulte e visualize itens da conta conectada. O sistema não altera o Drive.</p></div><div class="drawer-body"><div id="drive-status" class="settings-group"><h3>Conferindo conexão…</h3></div>${isAdmin ? '<div class="action-stack"><button class="button button-primary" data-action="connect-drive">Conectar conta para consulta</button><button class="button button-light" data-action="disconnect-drive" hidden>Desconectar</button></div>' : ''}<form class="drive-search" data-form="drive-search"><input name="query" type="search" minlength="2" maxlength="120" placeholder="Buscar arquivos no Drive" aria-label="Buscar arquivos no Drive"><button class="button button-light">Buscar</button></form><div class="drive-browser-toolbar"><button class="button button-light" data-action="drive-root">Meu Drive</button><button class="button button-light" data-action="drive-shared">Compartilhados comigo</button><strong>${escapeHtml(folderName)}</strong><a id="drive-current-folder-link" class="button button-light" href="#" target="_blank" rel="noopener noreferrer" hidden>Abrir no Drive</a><button class="button button-light" data-action="drive-back" hidden>← Voltar</button></div><div id="drive-files" class="drive-files" data-folder-id="${escapeHtml(folderId)}"><p class="settings-note">Carregando itens do Drive…</p></div><button class="button button-light" data-action="close-overlay">Fechar</button></div></div></section>`;
}

function openDriveCompanyFolder(folderId, folderName, parentFolderId, archived = false) {
  const returnPage = page === 'company-detail' ? 'company-detail' : 'companies';
  const returnRecord = returnPage === 'company-detail' ? record : null;
  const company = companiesForTable().find((item) => item.driveFolderId === folderId);
  page = 'drive-company-detail';
  record = { type: 'drive-company', returnPage };
  drawer = null; drawerReturn = null;
  driveCompanyView = {
    companyFolderId: folderId, companyName: folderName, parentFolderId, archived, ignored: companyIgnored(company),
    folderId: '', folderName: 'Pastas liberadas', folderTrail: [], entries: [], loading: false, error: '',
    assignments: { workCount: 1, workFolders: [], ignored: companyIgnored(company) }, assignmentsLoading: true,
    permittedFolderRootId: '', viewingAssignmentType: '', employeeListFolderId: '', viewingEmployeeStatus: '', viewingWorkIndex: null, driveEmployee: null, employeeFolderStatuses: {}, employeeFolderStatusesLoading: false, returnPage, returnRecord,
  };
  render();
  loadDriveEmployeeFolderAssignments(folderId);
}

function openDriveCompanyConfig() {
  if (!canManageRecords) return;
  page = 'drive-company-config';
  driveCompanyView.folderId = driveCompanyView.companyFolderId;
  driveCompanyView.folderName = driveCompanyView.companyName;
  driveCompanyView.permittedFolderRootId = isAdmin ? '' : driveCompanyView.companyFolderId;
  driveCompanyView.folderTrail = [];
  driveCompanyView.entries = [];
  driveCompanyView.viewingAssignmentType = '';
  driveCompanyView.employeeListFolderId = '';
  driveCompanyView.viewingEmployeeStatus = '';
  driveCompanyView.viewingWorkIndex = null;
  driveCompanyView.driveEmployee = null;
  driveCompanyView.loading = true;
  driveCompanyView.error = '';
  render();
  const contractorFolderId = driveCompanyView.companyFolderId;
  apiRequest(`/drive/validity-rules?companyFolderId=${encodeURIComponent(contractorFolderId)}`).then((result) => {
    if (page !== 'drive-company-config' || driveCompanyView.companyFolderId !== contractorFolderId) return;
    driveValidityRules = result.rules || DEFAULT_DRIVE_VALIDITY_RULES.map((rule) => ({ ...rule }));
    render();
  }).catch(reportApiError);
  loadDriveCompanyContents(contractorFolderId);
}

function closeDriveCompanyConfig() {
  if (!canManageRecords) return;
  page = 'drive-company-detail';
  returnToAssignedDriveFolders();
}

async function loadDriveEmployeeFolderAssignments(contractorFolderId = driveCompanyView.companyFolderId) {
  try {
    const cachedAssignment = driveEmployeeDirectory.loaded && !driveEmployeeDirectory.error
      ? driveEmployeeDirectory.assignments.find((item) => item.companyFolderId === contractorFolderId)
      : null;
    const assignments = cachedAssignment || (driveEmployeeDirectory.loaded && !driveEmployeeDirectory.error
      ? { workCount: 1, workFolders: [], ignored: false }
      : await apiRequest(`/drive/contractor-folders?companyFolderId=${encodeURIComponent(contractorFolderId)}`));
    if (driveCompanyView.companyFolderId !== contractorFolderId) return;
    driveCompanyView.assignments = assignments;
    driveCompanyView.ignored = Boolean(assignments.ignored);
  } catch (error) {
    if (driveCompanyView.companyFolderId === contractorFolderId) showToast(error.message || 'Não foi possível carregar as pastas configuradas.');
  }
  if (driveCompanyView.companyFolderId === contractorFolderId) {
    driveCompanyView.assignmentsLoading = false;
    if (page === 'drive-company-detail' && !driveCompanyView.viewingAssignmentType && Number(driveCompanyView.assignments.workCount) === 1) {
      const onlyWork = driveCompanyView.assignments.workFolders?.find((work) => Number(work.index) === 1);
      if (onlyWork?.activeFolderId) {
        openAssignedDriveEmployeeFolder('work-employee', 1, 'active');
        return;
      }
      if (onlyWork?.pjFolderId) {
        openAssignedDriveEmployeeFolder('work-employee', 1, 'pj');
        return;
      }
      if (onlyWork?.inactiveFolderId) {
        openAssignedDriveEmployeeFolder('work-employee', 1, 'inactive');
        return;
      }
      if (onlyWork?.folderId) {
        openAssignedDriveEmployeeFolder('work', 1);
        return;
      }
    }
    render();
  }
}

async function saveDriveValidityRules() {
  const labels = [0, 1, 3, 6, 12, 18, 24];
  const rules = driveValidityRules.map((rule, index) => {
    const numberInput = document.querySelector(`[data-validity-number="${index}"]`);
    const useNa = document.querySelector(`[data-validity-na="${index}"]`)?.checked;
    return {
      ...rule,
      number: useNa ? 'N/A' : numberInput?.value.trim() || '',
      months: labels[Number(document.querySelector(`[data-validity-months="${index}"]`)?.value)] ?? 24,
    };
  });
  if (rules.some((rule) => rule.number === '')) return showToast('Informe o número do documento ou marque N/A.');
  try {
    const companyFolderId = driveCompanyView.companyFolderId;
    const companyName = driveCompanyView.companyName;
    const result = await apiRequest('/drive/validity-rules', { method: 'PUT', body: { companyFolderId, rules } });
    if (driveCompanyView.companyFolderId === companyFolderId && page === 'drive-company-config') {
      driveValidityRules = result.rules;
      render();
    }
    invalidateDriveQuickPreviewForCompany(companyFolderId);
    showToast(`Validades de ${companyName} salvas. Reavaliando somente esta empreiteira.`);
    void refreshDriveCompanyAfterConfigChange(companyFolderId);
  } catch (error) { reportApiError(error); }
}

async function resetDriveValidityRules() {
  if (!window.confirm(`Tem certeza de que deseja restaurar as validades padrão do sistema para ${driveCompanyView.companyName}?`)) return;
  try {
    const companyFolderId = driveCompanyView.companyFolderId;
    const companyName = driveCompanyView.companyName;
    const result = await apiRequest('/drive/validity-rules', { method: 'POST', body: { companyFolderId } });
    if (driveCompanyView.companyFolderId === companyFolderId && page === 'drive-company-config') {
      driveValidityRules = result.rules || DEFAULT_DRIVE_VALIDITY_RULES.map((rule) => ({ ...rule }));
      render();
    }
    invalidateDriveQuickPreviewForCompany(companyFolderId);
    showToast(`Validades padrão restauradas para ${companyName}. Reavaliando somente esta empreiteira.`);
    void refreshDriveCompanyAfterConfigChange(companyFolderId);
  } catch (error) { reportApiError(error); }
}

async function saveDriveWorkCount(workCount) {
  const companyFolderId = driveCompanyView.companyFolderId;
  try {
    const assignments = await apiRequest('/drive/contractor-folders', {
      method: 'PUT', body: { companyFolderId, type: 'work-count', workCount: Number(workCount) },
    });
    if (driveCompanyView.companyFolderId === companyFolderId) driveCompanyView.assignments = assignments;
    render();
    showToast(`Quantidade de obras definida: ${workCount}.`);
    void refreshDriveCompanyAfterConfigChange(companyFolderId);
  } catch (error) {
    showToast(error.message || 'Não foi possível salvar a quantidade de obras.');
  }
}

async function saveDriveWorkFolder(workIndex, folderId = driveCompanyView.folderId) {
  const companyFolderId = driveCompanyView.companyFolderId;
  try {
    const assignments = await apiRequest('/drive/contractor-folders', {
      method: 'PUT', body: { companyFolderId, type: 'work', workIndex: Number(workIndex), folderId: folderId || null },
    });
    if (driveCompanyView.companyFolderId === companyFolderId) driveCompanyView.assignments = assignments;
    render();
    showToast(folderId ? `Pasta da Obra ${workIndex} salva.` : `Pasta da Obra ${workIndex} removida.`);
    void refreshDriveCompanyAfterConfigChange(companyFolderId);
  } catch (error) {
    showToast(error.message || 'Não foi possível salvar a pasta da obra.');
  }
}

async function saveDriveWorkEmployeeFolder(workIndex, status, folderId = driveCompanyView.folderId, folderNotFound = false) {
  const companyFolderId = driveCompanyView.companyFolderId;
  try {
    const assignments = await apiRequest('/drive/contractor-folders', {
      method: 'PUT', body: { companyFolderId, type: 'work-employee', workIndex: Number(workIndex), employeeStatus: status, folderId: folderId || null, folderNotFound },
    });
    if (driveCompanyView.companyFolderId === companyFolderId) driveCompanyView.assignments = assignments;
    render();
    const statusLabel = status === 'active' ? 'ativos' : status === 'pj' ? 'PJ' : 'desligados';
    showToast(folderNotFound
      ? `Pasta de funcionários ${statusLabel} da Obra ${workIndex} marcada como não existente/encontrada.`
      : folderId
        ? `Pasta de funcionários ${statusLabel} da Obra ${workIndex} salva.`
        : `Seleção de funcionários ${statusLabel} da Obra ${workIndex} removida.`);
    void refreshDriveCompanyAfterConfigChange(companyFolderId);
  } catch (error) {
    showToast(error.message || 'Não foi possível salvar a pasta de funcionários da obra.');
  }
}

function openAssignedDriveEmployeeFolder(type, requestedWorkIndex = null, employeeStatus = null) {
  const workIndex = Number(requestedWorkIndex);
  const assignment = type === 'work'
    ? driveCompanyView.assignments.workFolders?.find((work) => Number(work.index) === workIndex)
    : type === 'work-employee'
      ? (() => { const work = driveCompanyView.assignments.workFolders?.find((item) => Number(item.index) === workIndex); const key = ['active', 'inactive', 'pj'].includes(employeeStatus) ? employeeStatus : 'inactive'; return work ? { folderId: work[`${key}FolderId`], folderName: work[`${key}FolderName`] } : null; })()
    : driveCompanyView.assignments[type === 'active' ? 'activeFolderId' : 'inactiveFolderId']
      ? { folderId: driveCompanyView.assignments[`${type}FolderId`], folderName: driveCompanyView.assignments[`${type}FolderName`] }
      : null;
  const folderId = assignment?.folderId;
  const folderName = assignment?.folderName;
  if (!folderId) return;
  driveCompanyView.folderTrail = [];
  driveCompanyView.permittedFolderRootId = isAdmin ? '' : folderId;
  driveCompanyView.viewingAssignmentType = type === 'work' || type === 'work-employee' ? `${type}-${workIndex}-${employeeStatus || ''}` : type;
  driveCompanyView.employeeListFolderId = type === 'work-employee' ? folderId : '';
  driveCompanyView.viewingEmployeeStatus = type === 'work-employee' ? (['active', 'inactive', 'pj'].includes(employeeStatus) ? employeeStatus : 'inactive') : '';
  driveCompanyView.viewingWorkIndex = type === 'work-employee' ? workIndex : null;
  driveCompanyView.driveEmployee = null;
  driveCompanyView.employeeFolderStatuses = {};
  driveCompanyView.employeeFolderStatusesLoading = false;
  driveCompanyView.folderId = folderId;
  driveCompanyView.folderName = folderName;
  driveCompanyView.entries = [];
  loadDriveCompanyContents(folderId);
}

function returnToAssignedDriveFolders() {
  driveCompanyView.permittedFolderRootId = '';
  driveCompanyView.viewingAssignmentType = '';
  driveCompanyView.employeeListFolderId = '';
  driveCompanyView.viewingEmployeeStatus = '';
  driveCompanyView.viewingWorkIndex = null;
  driveCompanyView.driveEmployee = null;
  driveCompanyView.folderId = '';
  driveCompanyView.folderName = 'Pastas liberadas';
  driveCompanyView.folderTrail = [];
  driveCompanyView.entries = [];
  driveCompanyView.loading = false;
  driveCompanyView.error = '';
  render();
}

async function loadDriveCompanyContents(folderId) {
  driveCompanyView.loading = true;
  driveCompanyView.error = '';
  render();
  try {
    const companyConfigRoot = !isAdmin && page === 'drive-company-config'
      ? `&configCompanyId=${encodeURIComponent(driveCompanyView.companyFolderId)}` : '';
    const allowedRoot = !isAdmin && !companyConfigRoot && driveCompanyView.permittedFolderRootId
      ? `&allowedRootId=${encodeURIComponent(driveCompanyView.permittedFolderRootId)}` : '';
    const result = await apiRequest(`/drive/files?folderId=${encodeURIComponent(folderId)}${companyConfigRoot || allowedRoot}`);
    if (driveCompanyView.folderId !== folderId) return;
    driveCompanyView.entries = result.files || [];
    driveCompanyView.loading = false;
    render();
    if (driveCompanyView.ignored) {
      driveCompanyView.employeeFolderStatuses = {};
      driveCompanyView.employeeFolderStatusesLoading = false;
      driveCompanyView.documentFolderStatuses = {};
      driveCompanyView.documentFolderStatusesLoading = false;
    } else if (driveCompanyView.employeeListFolderId === folderId) loadDriveEmployeeFolderStatuses(folderId);
    else if (driveCompanyView.driveEmployee?.id === folderId) {
      const documentFolderIds = (result.files || []).filter((entry) => entry.mimeType === 'application/vnd.google-apps.folder').map((entry) => entry.id);
      loadDriveDocumentFolderStatuses(folderId, documentFolderIds);
    }
    else {
      driveCompanyView.employeeFolderStatuses = {};
      driveCompanyView.employeeFolderStatusesLoading = false;
    }
  } catch (error) {
    if (driveCompanyView.folderId !== folderId) return;
    driveCompanyView.loading = false;
    driveCompanyView.error = error.message || 'Falha ao carregar a pasta do Drive.';
    render();
  }
}

async function loadDriveDocumentFolderStatuses(employeeFolderId, folderIds) {
  if (driveCompanyView.folderId !== employeeFolderId || driveCompanyView.driveEmployee?.id !== employeeFolderId) return;
  const foldersToReview = folderIds.filter((folderId) => {
    const folder = driveCompanyView.entries.find((entry) => entry.id === folderId);
    return /^\d/.test(String(folder?.name || ''));
  });
  driveCompanyView.documentFolderStatuses = Object.fromEntries(folderIds.filter((folderId) => !foldersToReview.includes(folderId)).map((folderId) => [folderId, {
    folderId, status: 'ignored', complete: true, files: 0, noDateFiles: 0, latestDate: null, expiresOn: null,
  }]));
  driveCompanyView.documentFolderStatusesLoading = foldersToReview.length > 0;
  render();
  if (!foldersToReview.length) return;
  try {
    const allowedRootId = driveCompanyView.permittedFolderRootId || employeeFolderId;
    const chunks = [];
    for (let offset = 0; offset < foldersToReview.length; offset += 50) chunks.push(foldersToReview.slice(offset, offset + 50));
    const results = [];
    for (const ids of chunks) {
      results.push(await apiRequest(`/drive/folder-validity?folderIds=${encodeURIComponent(ids.join(','))}&allowedRootId=${encodeURIComponent(allowedRootId)}&companyFolderId=${encodeURIComponent(driveCompanyView.companyFolderId || '')}&today=${encodeURIComponent(todayISO())}`));
    }
    if (driveCompanyView.folderId !== employeeFolderId || driveCompanyView.driveEmployee?.id !== employeeFolderId) return;
    driveCompanyView.documentFolderStatuses = Object.fromEntries(results.flatMap((result) => (result.folders || []).map((folder) => [folder.folderId, folder])));
  } catch {
    if (driveCompanyView.folderId !== employeeFolderId || driveCompanyView.driveEmployee?.id !== employeeFolderId) return;
    driveCompanyView.documentFolderStatuses = {};
  } finally {
    if (driveCompanyView.folderId === employeeFolderId && driveCompanyView.driveEmployee?.id === employeeFolderId) {
      driveCompanyView.documentFolderStatusesLoading = false;
      render();
    }
  }
}

async function loadDriveEmployeeFolderStatuses(folderId) {
  if (driveCompanyView.folderId !== folderId || driveCompanyView.employeeListFolderId !== folderId) return;
  driveCompanyView.employeeFolderStatuses = {};
  driveCompanyView.employeeFolderStatusesLoading = true;
  render();
  try {
    const allowedRootId = driveCompanyView.permittedFolderRootId || folderId;
    const result = await apiRequest(`/drive/employee-folder-statuses?folderId=${encodeURIComponent(folderId)}&allowedRootId=${encodeURIComponent(allowedRootId)}&companyFolderId=${encodeURIComponent(driveCompanyView.companyFolderId || '')}&today=${encodeURIComponent(todayISO())}`);
    if (driveCompanyView.folderId !== folderId || driveCompanyView.employeeListFolderId !== folderId) return;
    driveCompanyView.employeeFolderStatuses = Object.fromEntries((result.employees || []).map((employee) => [employee.id, employee]));
  } catch {
    if (driveCompanyView.folderId !== folderId || driveCompanyView.employeeListFolderId !== folderId) return;
    driveCompanyView.employeeFolderStatuses = {};
  } finally {
    if (driveCompanyView.folderId === folderId && driveCompanyView.employeeListFolderId === folderId) {
      driveCompanyView.employeeFolderStatusesLoading = false;
      render();
    }
  }
}

function openDriveCompanySubfolder(folderId, folderName) {
  driveCompanyView.folderTrail.push({ id: driveCompanyView.folderId, name: driveCompanyView.folderName });
  driveCompanyView.folderId = folderId;
  driveCompanyView.folderName = folderName;
  driveCompanyView.entries = [];
  loadDriveCompanyContents(folderId);
}

function backDriveCompanySubfolder() {
  const previous = driveCompanyView.folderTrail.pop();
  if (!previous) return;
  driveCompanyView.folderId = previous.id;
  driveCompanyView.folderName = previous.name;
  driveCompanyView.entries = [];
  loadDriveCompanyContents(previous.id);
}

function openDriveEmployeePage(folderId, folderName) {
  driveCompanyView.driveEmployee = { id: folderId, name: folderName };
  driveCompanyView.documentFolderStatuses = {};
  driveCompanyView.documentFolderStatusesLoading = false;
  openDriveCompanySubfolder(folderId, folderName);
}

function backFromDriveEmployee() {
  if (!driveCompanyView.driveEmployee) return;
  if (driveCompanyView.folderTrail.length > 1) {
    backDriveCompanySubfolder();
    return;
  }
  driveCompanyView.driveEmployee = null;
  backDriveCompanySubfolder();
}

function closeDriveCompanyPage() {
  const returnPage = driveCompanyView.returnPage || 'companies';
  const returnRecord = driveCompanyView.returnRecord;
  page = returnPage;
  record = returnPage === 'company-detail' ? returnRecord : null;
  driveCompanyView = { companyFolderId: '', companyName: '', parentFolderId: '', folderId: '', folderName: '', folderTrail: [], entries: [], loading: false, error: '', assignments: { workCount: 1, workFolders: [], ignored: false }, assignmentsLoading: false, permittedFolderRootId: '', viewingAssignmentType: '', employeeListFolderId: '', viewingEmployeeStatus: '', viewingWorkIndex: null, driveEmployee: null, employeeFolderStatuses: {}, employeeFolderStatusesLoading: false, returnPage: 'companies', returnRecord: null, ignored: false };
  render();
}

function openCompanyPage(id) {
  const previous = page === 'company-detail' && record?.id === id ? record : null;
  record = { type: 'company', id, returnPage: previous?.returnPage || 'companies', returnId: previous?.returnId || null };
  page = 'company-detail'; drawer = null; drawerReturn = null; companyTab = 'active'; showCompanyEmployeeForm = false; render();
}

function openEmployeePage(id) {
  const sameRecord = page === 'employee-detail' && record?.id === id ? record : null;
  const companyDrawer = drawer?.type === 'company' ? drawer : drawerReturn?.type === 'company' ? drawerReturn : null;
  const returnPage = sameRecord?.returnPage || (page === 'company-detail' ? 'company-detail' : companyDrawer ? 'company-detail' : 'employees');
  const returnId = sameRecord?.returnId || (page === 'company-detail' ? record?.id : companyDrawer?.id || null);
  record = { type: 'employee', id, returnPage, returnId };
  page = 'employee-detail'; drawer = null; drawerReturn = null; showDocumentForm = false; expiryDrafts = {}; render();
}

function backFromRecord() {
  if (!record) { page = 'companies'; render(); return; }
  const previous = record;
  page = previous.returnPage || (previous.type === 'company' ? 'companies' : 'employees');
  record = page === 'company-detail' ? { type: 'company', id: previous.returnId, returnPage: 'companies' } : null;
  drawer = null; drawerReturn = null; render();
}

function prepareDriveDirectoryEmployee(worker) {
  const assignment = driveEmployeeDirectory.assignments.find((item) => item.companyFolderId === worker.companyFolderId) || { workCount: worker.workIndex, workFolders: [] };
  driveCompanyView = {
    companyFolderId: worker.companyFolderId,
    companyName: worker.companyName,
    parentFolderId: '',
    archived: false,
    ignored: Boolean(worker.ignored),
    folderId: worker.employeeRootFolderId,
    folderName: worker.employeeRootName || (worker.employeeStatus === 'active' ? 'Funcionários ativos' : worker.employeeStatus === 'pj' ? 'PJ' : 'Funcionários desligados'),
    folderTrail: [], entries: [], loading: false, error: '',
    assignments: assignment,
    assignmentsLoading: false,
    permittedFolderRootId: isAdmin ? '' : worker.employeeRootFolderId,
    viewingAssignmentType: `work-employee-${worker.workIndex}-${worker.employeeStatus}`,
    employeeListFolderId: worker.employeeRootFolderId,
    viewingEmployeeStatus: worker.employeeStatus,
    viewingWorkIndex: worker.workIndex,
    driveEmployee: null,
    employeeFolderStatuses: {}, employeeFolderStatusesLoading: false,
    documentFolderStatuses: {}, documentFolderStatusesLoading: false,
    returnPage: 'employees', returnRecord: null,
  };
}

function invalidateDriveEmployeeDirectory() {
  driveEmployeeDirectory.generation += 1;
  driveEmployeeDirectory = { employees: [], assignments: [], errors: [], loading: false, loaded: false, error: '', companyFolderIdsKey: '', validityByEmployee: {}, validityLoading: false, validityLoaded: false, validityDate: '', validityErrors: [], generation: driveEmployeeDirectory.generation };
  if (page === 'employees') render();
}

function invalidateDriveQuickPreviewForCompany(companyFolderId) {
  const suffix = `:${companyFolderId}`;
  for (const key of driveQuickPreviewCache.keys()) {
    if (key.endsWith(suffix)) driveQuickPreviewCache.delete(key);
  }
}

function openDriveDirectoryEmployee(directoryKey, quick = false) {
  const worker = driveEmployeeDirectory.employees.find((item) => item.directoryKey === directoryKey);
  if (!worker) return;
  prepareDriveDirectoryEmployee(worker);
  if (quick) {
    drawerReturn = null;
    drawer = { type: 'drive-employee', id: worker.id, name: worker.name, loading: true, entries: [], folderStatuses: {}, error: '' };
    renderDrawer();
    loadDriveQuickPreview(drawer);
    return;
  }
  page = 'drive-company-detail';
  record = { type: 'drive-company', returnPage: 'employees', returnRecord: null };
  drawer = null; drawerReturn = null;
  render();
  openDriveEmployeePage(worker.id, worker.name);
}

document.addEventListener('pointerover', (event) => {
  const button = event.target.closest('[data-action="quick-drive-employee"]');
  if (!button || event.pointerType === 'touch') return;
  clearTimeout(driveQuickPreviewHoverTimer);
  const employeeId = button.dataset.id;
  driveQuickPreviewHoverTimer = setTimeout(() => prefetchDriveQuickPreview(employeeId), 140);
});

document.addEventListener('pointerout', (event) => {
  if (!event.target.closest('[data-action="quick-drive-employee"]')) return;
  if (event.relatedTarget?.closest?.('[data-action="quick-drive-employee"]')) return;
  clearTimeout(driveQuickPreviewHoverTimer);
});

document.addEventListener('focusin', (event) => {
  const button = event.target.closest('[data-action="quick-drive-employee"]');
  if (button) prefetchDriveQuickPreview(button.dataset.id);
});

document.addEventListener('click', (event) => {
  const pageButton = event.target.closest('[data-page]');
  if (pageButton) { if (pageButton.dataset.page === 'technical-create') editingInspectionReportId = null; page = pageButton.dataset.page; drawer = null; drawerReturn = null; record = null; setMobileNav(false); if (!window.matchMedia('(max-width: 720px)').matches) pageButton.blur(); render(); return; }
  const button = event.target.closest('[data-action]');
  if (!button) return;
  const { action, id, value } = button.dataset;
  if (action === 'reload-drive-works') {
    driveWorksLoaded = false;
    driveWorksError = '';
    void loadDriveWorks();
  }
  else if (action === 'drive-works-status-filter') {
    driveWorksTab = value;
    render();
  }
  else if (action === 'open-drive-work-folder') {
    page = 'drive-work-detail';
    drawer = null;
    drawerReturn = null;
    const workConfig = [...(driveWorksDirectory.folders || []), ...(driveWorksDirectory.archivedFolders || [])].find((work) => work.id === id);
    const ignored = (driveWorksDirectory.ignoredFolderIds || []).includes(id);
    driveWorkView = { workRootId: id, workName: value || 'Obra', folderId: id, folderName: value || 'Obra', folderTrail: [], entries: [], loading: false, error: '', ignored, archived: button.dataset.archive === 'true', workCount: Number(workConfig?.workCount) || 1, workFolders: workConfig?.workFolders || [] };
    render();
    void loadDriveWorkContents(id);
  }
  else if (action === 'configure-drive-work' && canManageRecords) {
    page = 'drive-work-config';
    driveWorkView.folderId = driveWorkView.workRootId;
    driveWorkView.folderName = driveWorkView.workName;
    driveWorkView.folderTrail = [];
    render();
    void loadDriveWorkContents(driveWorkView.workRootId);
  }
  else if (action === 'set-drive-record-work-count' && canManageRecords) {
    void saveDriveRecordWorkCount(Number(value));
  }
  else if (action === 'assign-drive-subwork-current-folder' && canManageRecords) {
    void saveDriveSubworkFolder(Number(button.dataset.index), driveWorkView.folderId);
  }
  else if (action === 'clear-drive-subwork-folder' && canManageRecords) {
    void saveDriveSubworkFolder(Number(button.dataset.index), null);
  }
  else if (action === 'assign-drive-report-current-folder' && canManageRecords) {
    void saveDriveReportFolder(Number(button.dataset.index), driveWorkView.folderId);
  }
  else if (action === 'clear-drive-report-folder' && canManageRecords) {
    void saveDriveReportFolder(Number(button.dataset.index), null);
  }
  else if (action === 'close-drive-work-config' && canManageRecords) {
    page = 'drive-work-detail';
    render();
  }
  else if (action === 'open-drive-work-subfolder') {
    driveWorkView.folderTrail.push({ id: driveWorkView.folderId, name: driveWorkView.folderName });
    driveWorkView.folderId = id;
    driveWorkView.folderName = value || 'Pasta';
    void loadDriveWorkContents(id);
  }
  else if (action === 'back-drive-work-subfolder') {
    const previous = driveWorkView.folderTrail.pop();
    if (previous) {
      driveWorkView.folderId = previous.id;
      driveWorkView.folderName = previous.name;
      void loadDriveWorkContents(previous.id);
    }
  }
  else if (action === 'close-drive-work-page') {
    page = 'works';
    driveWorkView = { workRootId: '', workName: '', folderId: '', folderName: '', folderTrail: [], entries: [], loading: false, error: '', ignored: false, archived: false, workCount: 1, workFolders: [] };
    render();
  }
  else if (action === 'reload-drive-work-content') {
    void loadDriveWorkContents();
  }
  else if (action === 'reload-inspection-reports') {
    inspectionReportsError = '';
    void loadInspectionReports();
  }
  else if (action === 'edit-inspection-report') {
    const report = inspectionReports.find((item) => item.id === id);
    if (!report) { showToast('Este relatório não está mais disponível. Atualize a lista e tente novamente.'); return; }
    editingInspectionReportId = report.id;
    page = 'technical-create';
    render();
  }
  else if (action === 'toggle-inspection-stage') {
    const selected = button.getAttribute('aria-pressed') !== 'true';
    button.setAttribute('aria-pressed', String(selected));
    button.classList.toggle('selected', selected);
  }
  else if (action === 'show-inspection-stage-input') {
    const editor = document.querySelector('[data-inspection-custom-stage]');
    if (editor) { editor.hidden = false; editor.querySelector('input')?.focus(); }
  }
  else if (action === 'save-inspection-stage') {
    const editor = document.querySelector('[data-inspection-custom-stage]');
    const input = editor?.querySelector('input');
    const stage = input?.value.trim();
    const options = document.querySelector('.inspection-stage-options');
    if (!stage) { showToast('Digite o nome da etapa que deseja adicionar.'); input?.focus(); return; }
    if (stage.length > 100) { showToast('O nome da etapa deve ter até 100 caracteres.'); input?.focus(); return; }
    const existing = [...(options?.querySelectorAll('[data-action="toggle-inspection-stage"]') || [])].find((item) => item.dataset.stage.toLocaleLowerCase('pt-BR') === stage.toLocaleLowerCase('pt-BR'));
    if (existing) {
      existing.setAttribute('aria-pressed', 'true');
      existing.classList.add('selected');
    } else if (options) {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'inspection-stage-chip selected';
      chip.dataset.action = 'toggle-inspection-stage';
      chip.dataset.stage = stage;
      chip.setAttribute('aria-pressed', 'true');
      chip.textContent = stage;
      options.append(chip);
    }
    if (input) input.value = '';
    if (editor) editor.hidden = true;
  }
  else if (action === 'delete-inspection-report') {
    void deleteInspectionReport(id);
  }
  else if (action === 'show-expiring-employees') {
    page = 'employees';
    employeeFilters = { search: '', companyId: '', status: '', documentState: 'expiring', validity: '' };
    employeePage = 1;
    drawer = null;
    record = null;
    setMobileNav(false);
    render();
  }
  else if (action === 'show-active-companies') {
    page = 'companies';
    companyFilters = { search: '', status: 'active' };
    drawer = null;
    record = null;
    setMobileNav(false);
    render();
  }
  else if (action === 'show-active-employees') {
    page = 'employees';
    employeeFilters = { search: '', companyId: '', status: 'active', documentState: '', validity: '' };
    employeePage = 1;
    drawer = null;
    record = null;
    setMobileNav(false);
    render();
  }
  else if (action === 'show-attention-employees') {
    page = 'employees';
    employeeFilters = { search: '', companyId: '', status: '', documentState: '', validity: 'attention' };
    employeePage = 1;
    drawer = null;
    record = null;
    setMobileNav(false);
    render();
  }
  else if (action === 'toggle-mobile-nav') setMobileNav(!sidebar.classList.contains('mobile-open'));
  else if (action === 'close-mobile-nav') setMobileNav(false);
  else if (action === 'toggle-company-form') { showCompanyForm = !showCompanyForm; render(); }
  else if (action === 'toggle-employee-form') { showEmployeeForm = !showEmployeeForm; render(); }
  else if (action === 'toggle-company-employee-form') { showCompanyEmployeeForm = !showCompanyEmployeeForm; companyTab = 'active'; render(); }
  else if (action === 'view-company') openCompanyPage(id);
  else if (action === 'view-employee') openEmployeePage(id);
  else if (action === 'open-drive-company') openDriveCompanyFolder(id, value, button.dataset.parentId, button.dataset.archive === 'true');
  else if (action === 'quick-drive-company') { drawerReturn = null; drawer = { type: 'drive-company', companyFolderId: id }; renderDrawer(); }
  else if (action === 'revalidate-drive-company') revalidateDriveCompany(id);
  else if (action === 'configure-drive-company' && canManageRecords) openDriveCompanyConfig();
  else if (action === 'save-drive-validity-rules' && canManageRecords) saveDriveValidityRules();
  else if (action === 'reset-drive-validity-rules' && canManageRecords) resetDriveValidityRules();
  else if (action === 'close-drive-company-config' && canManageRecords) closeDriveCompanyConfig();
  else if (action === 'drive-company-list-back') closeDriveCompanyPage();
  else if (action === 'drive-company-open-folder') openDriveCompanySubfolder(id, value);
  else if (action === 'open-drive-employee') openDriveEmployeePage(id, value);
  else if (action === 'quick-drive-employee') { drawerReturn = null; drawer = { type: 'drive-employee', id, name: value, loading: true, entries: [], folderStatuses: {}, error: '' }; renderDrawer(); loadDriveQuickPreview(drawer); }
  else if (action === 'quick-drive-directory-employee') openDriveDirectoryEmployee(button.dataset.key, true);
  else if (action === 'open-drive-directory-employee') openDriveDirectoryEmployee(button.dataset.key, false);
  else if (action === 'quick-drive-documents-folder' && drawer?.type === 'drive-employee') loadDriveQuickDocumentFolder(id, value, false);
  else if (action === 'quick-drive-documents-subfolder' && drawer?.type === 'drive-employee') loadDriveQuickDocumentFolder(id, value, true);
  else if (action === 'quick-drive-documents-back' && drawer?.type === 'drive-employee') backDriveQuickDocumentFolder();
  else if (action === 'open-drive-employee-from-drawer') { drawer = null; drawerReturn = null; openDriveEmployeePage(id, value); }
  else if (action === 'drive-employee-back') backFromDriveEmployee();
  else if (action === 'drive-company-back') backDriveCompanySubfolder();
  else if (action === 'open-assigned-drive-folder') openAssignedDriveEmployeeFolder(button.dataset.type, button.dataset.index, button.dataset.status);
  else if (action === 'set-drive-work-count' && canManageRecords) saveDriveWorkCount(button.dataset.value);
  else if (action === 'assign-drive-work-current-folder' && canManageRecords) saveDriveWorkFolder(button.dataset.index);
  else if (action === 'clear-drive-work-folder' && canManageRecords) saveDriveWorkFolder(button.dataset.index, null);
  else if (action === 'assign-drive-work-employee-current' && canManageRecords) saveDriveWorkEmployeeFolder(button.dataset.index, button.dataset.status);
  else if (action === 'mark-drive-work-employee-not-found' && canManageRecords) saveDriveWorkEmployeeFolder(button.dataset.index, button.dataset.status, null, true);
  else if (action === 'clear-drive-work-employee' && canManageRecords) saveDriveWorkEmployeeFolder(button.dataset.index, button.dataset.status, null);
  else if (action === 'drive-assigned-folders-back' && !isAdmin) returnToAssignedDriveFolders();
  else if (action === 'quick-company' || action === 'open-company') { drawer = { type: 'company', id }; drawerReturn = null; companyTab = 'active'; renderDrawer(); }
  else if (action === 'quick-employee' || action === 'open-employee') { drawerReturn = drawer?.type === 'company' ? drawer : null; drawer = { type: 'employee', id }; showDocumentForm = false; expiryDrafts = {}; renderDrawer(); }
  else if (action === 'back-to-record-list') backFromRecord();
  else if (action === 'close-overlay') { drawer = drawerReturn; drawerReturn = null; renderDrawer(); }
  else if (action === 'company-tab') { companyTab = value; render(); }
  else if (action === 'company-status-filter') { companyFilters.status = value; render(); }
  else if (action === 'employee-page') {
    const requestedPage = Number(value);
    if (Number.isInteger(requestedPage) && requestedPage >= 1) {
      employeePage = requestedPage;
      render();
      document.querySelector('.employee-pagination')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }
  else if (action === 'toggle-document-folder') {
    const key = `${id}::${value}`;
    if (openDocumentFolders.has(key)) openDocumentFolders.delete(key);
    else openDocumentFolders.add(key);
    render();
  }
  else if (action === 'toggle-company-status') toggleCompany(id);
  else if (action === 'toggle-employee-status') toggleEmployee(id);
  else if (action === 'delete-company') deleteCompany(id);
  else if (action === 'delete-employee') deleteEmployee(id);
  else if (action === 'delete-document') deleteDocument(id);
  else if (action === 'transfer-employee') transferEmployee(id, button);
  else if (action === 'toggle-doc-form') { showDocumentForm = !showDocumentForm; render(); }
  else if (action === 'save-expiry') saveExpiry(id);
  else if (action === 'open-settings') { page = 'gmail-settings'; drawer = null; drawerReturn = null; record = null; render(); loadGmailStatus(); loadNotificationsSettings(); }
  else if (action === 'open-accessibility') { drawer = { type: 'accessibility' }; renderDrawer(); }
  else if (action === 'reset-accessibility') {
    accessibilityPreferences = { textSize: 2, highContrast: false, reducedMotion: false, darkTheme: false };
    localStorage.removeItem(ACCESSIBILITY_STORAGE_KEY);
    applyAccessibilityPreferences(); renderDrawer();
  }
  else if (action === 'refresh-settings') { settingsDataLoaded = false; loadSettingsData(true); }
  else if (action === 'add-recipient') addNotificationRecipient();
  else if (action === 'remove-recipient') removeNotificationRecipient(button);
  else if (action === 'toggle-notification-day') {
    const isBlocked = button.getAttribute('aria-pressed') !== 'true';
    button.setAttribute('aria-pressed', String(isBlocked));
    button.classList.toggle('blocked', isBlocked);
    const dayName = { 0: 'Domingo', 1: 'Segunda-feira', 2: 'Terça-feira', 3: 'Quarta-feira', 4: 'Quinta-feira', 5: 'Sexta-feira', 6: 'Sábado' }[button.dataset.day];
    button.setAttribute('aria-label', `${dayName}: ${isBlocked ? 'sem envio' : 'envio permitido'}`);
    button.querySelector('small').textContent = isBlocked ? 'Sem envio' : 'Envia';
  }
  else if (action === 'logout-other-sessions') endOtherSessions();
  else if (action === 'email-preview') { drawer = { type: 'email-preview' }; renderDrawer(); }
  else if (action === 'drive-info' && isAdmin) { drawer = { type: 'drive-info', folderId: 'root', folderName: 'Meu Drive', parentFolderId: '', sharedWithMe: false, folderTrail: [] }; renderDrawer(); loadDriveStatus(); }
  else if (action === 'drive-open-folder') loadDriveFolder(id, value, false);
  else if (action === 'drive-root') loadDriveFolder('root', 'Meu Drive', false);
  else if (action === 'drive-shared') { if (drawer) drawer.folderTrail = []; loadDriveFolder('root', 'Compartilhados comigo', true); }
  else if (action === 'drive-back') {
    const previous = drawer?.folderTrail?.pop();
    if (previous) loadDriveFolder(previous.id, previous.name, previous.sharedWithMe, true);
    else loadDriveFolder('root', drawer?.sharedWithMe ? 'Compartilhados comigo' : 'Meu Drive', drawer?.sharedWithMe || false);
  }
  else if (action === 'reload-data') { invalidateDriveEmployeeDirectory(); loadRemoteData().then(() => showToast('Dados atualizados do PostgreSQL e do Drive.')).catch(reportApiError); }
  else if (action === 'reset-demo') resetDemo();
});

document.addEventListener('change', (event) => {
  const target = event.target;
  if (target.matches('[data-inspection-work]')) {
    updateInspectionSubworkField(target.value);
    return;
  }
  if (target.matches('[data-validity-na]')) {
    const numberInput = document.querySelector(`[data-validity-number="${target.dataset.validityNa}"]`);
    const validityInput = document.querySelector(`[data-validity-months="${target.dataset.validityNa}"]`);
    if (numberInput) {
      numberInput.disabled = target.checked;
      if (!target.checked) numberInput.focus();
    }
    if (validityInput) validityInput.disabled = target.checked;
    return;
  }
  if (target.matches('[data-ignore-company]')) {
    target.disabled = true;
    saveCompanyIgnore(target, target.checked).finally(() => { target.disabled = false; });
    return;
  }
  if (target.matches('[data-ignore-work]')) {
    target.disabled = true;
    saveWorkIgnore(target, target.checked).finally(() => { target.disabled = false; });
    return;
  }
  if (target.matches('[data-system-preference="dateFormat"]')) {
    systemPreferences.dateFormat = target.value === 'iso' ? 'iso' : 'br';
    persistSystemPreferences();
    render();
    return;
  }
  if (target.matches('[data-accessibility-theme]')) {
    accessibilityPreferences.darkTheme = target.value === 'dark';
    localStorage.setItem(ACCESSIBILITY_STORAGE_KEY, JSON.stringify(accessibilityPreferences));
    applyAccessibilityPreferences();
    return;
  }
  if (target.matches('[data-text-size]')) {
    accessibilityPreferences.textSize = Number(target.value);
    localStorage.setItem(ACCESSIBILITY_STORAGE_KEY, JSON.stringify(accessibilityPreferences));
    document.body.dataset.textSize = target.value;
    const label = target.parentElement.querySelector('[data-text-size-label]');
    const labels = ['Muito pequeno', 'Pequeno', 'Padrão', 'Grande', 'Muito grande'];
    label.value = labels[accessibilityPreferences.textSize];
    label.textContent = labels[accessibilityPreferences.textSize];
    target.setAttribute('aria-valuetext', labels[accessibilityPreferences.textSize]);
    return;
  }
  if (target.matches('[data-accessibility]')) {
    accessibilityPreferences[target.dataset.accessibility] = target.checked;
    localStorage.setItem(ACCESSIBILITY_STORAGE_KEY, JSON.stringify(accessibilityPreferences));
    applyAccessibilityPreferences();
    return;
  }
  if (!target.matches('[data-filter]')) return;
  const filter = target.dataset.filter;
  if (filter === 'employee-company') employeeFilters.companyId = target.value;
  if (filter === 'employee-status') employeeFilters.status = target.value;
  if (filter === 'employee-docs') employeeFilters.documentState = target.value;
  if (filter === 'employee-validity') employeeFilters.validity = target.value;
  if (filter.startsWith('employee-')) employeePage = 1;
  render();
});

document.addEventListener('input', (event) => {
  const target = event.target;
  if (target.matches('[data-validity-months]')) {
    const labels = ['N/A', '1 mês', '3 meses', '6 meses', '1 ano', '1.5 anos', '2 anos'];
    const label = document.querySelector(`[data-validity-label="${target.dataset.validityMonths}"]`);
    if (label) label.textContent = labels[Number(target.value)] || '2 anos';
    return;
  }
  if (target.matches('[data-expiry-draft]')) { expiryDrafts[target.dataset.expiryDraft] = target.value; return; }
  if (!target.matches('[data-filter="employee-search"], [data-filter="company-search"], [data-filter="works-search"]')) return;
  const key = target.dataset.filter;
  const cursor = target.selectionStart;
  if (key === 'employee-search') { employeeFilters.search = target.value; employeePage = 1; }
  else if (key === 'company-search') companyFilters.search = target.value;
  else driveWorksSearch = target.value;
  const focusSelector = `[data-filter="${key}"]`;
  if (page === 'employees') main.innerHTML = renderEmployees();
  else if (page === 'companies') main.innerHTML = renderCompanies();
  else if (page === 'works') main.innerHTML = renderWorks();
  const nextInput = document.querySelector(focusSelector);
  if (nextInput && nextInput.type !== 'file') { nextInput.focus(); if (typeof nextInput.setSelectionRange === 'function') nextInput.setSelectionRange(cursor, cursor); }
});

document.addEventListener('submit', (event) => {
  const form = event.target.closest('[data-form]');
  if (!form) return;
  event.preventDefault();
  const values = Object.fromEntries(new FormData(form).entries());
  if (form.dataset.form === 'company') createCompany(values);
  if (form.dataset.form === 'employee') createEmployee(values);
  if (form.dataset.form === 'document') createDocument(values);
  if (form.dataset.form === 'notifications') saveNotifications(values, form);
  if (form.dataset.form === 'inspection-report') createInspectionReport(values, form);
  if (form.dataset.form === 'profile') updateProfile(values);
  if (form.dataset.form === 'drive-search' && values.query?.trim()) searchDriveFiles(values.query.trim());
});

document.addEventListener('input', (event) => {
  if (event.target.matches('[name="testRecipient"]')) updateGmailTestButton();
});

document.addEventListener('click', (event) => {
  const button = event.target.closest('[data-action="connect-drive"], [data-action="disconnect-drive"], [data-action="connect-gmail"], [data-action="disconnect-gmail"], [data-action="send-gmail-test"], [data-action="send-gmail-summary"]');
  if (!button) return;
  event.preventDefault();
  if (button.dataset.action === 'connect-drive') connectDrive();
  if (button.dataset.action === 'disconnect-drive') disconnectDrive();
  if (button.dataset.action === 'connect-gmail') connectGmail();
  if (button.dataset.action === 'disconnect-gmail') disconnectGmail();
  if (button.dataset.action === 'send-gmail-test') sendGmailTest(button);
  if (button.dataset.action === 'send-gmail-summary') sendGmailSummary(button);
});

document.addEventListener('keydown', (event) => {
  const clickableRow = event.target.closest?.('tr.click-row[tabindex="0"]');
  if (clickableRow && event.target === clickableRow && (event.key === 'Enter' || event.key === ' ')) {
    event.preventDefault();
    clickableRow.click();
    return;
  }
  if (event.key !== 'Escape') return;
  setMobileNav(false);
  if (drawer) { drawer = null; renderDrawer(); }
});

async function createCompany(values) {
  const name = String(values.name || '').trim();
  if (!name) return;
  try {
    await apiRequest('/contractors', { method: 'POST', body: { name, cnpj: String(values.cnpj || '').trim() || null } });
    showCompanyForm = false; await loadRemoteData(); showToast('Empreiteira cadastrada no PostgreSQL.');
  } catch (error) { reportApiError(error); }
}

async function createEmployee(values) {
  const fullName = String(values.fullName || '').trim();
  if (!fullName || !values.companyId) return;
  try {
    await apiRequest('/employees', { method: 'POST', body: {
      fullName, jobTitle: String(values.jobTitle || '').trim(), birthDate: values.birthDate || null,
      contractorId: values.companyId,
    } });
    showEmployeeForm = false;
    if (page === 'company-detail' && record?.id === values.companyId) {
      showCompanyEmployeeForm = false;
      companyTab = 'active';
    }
    await loadRemoteData(); showToast('Colaborador cadastrado no PostgreSQL.');
  } catch (error) { reportApiError(error); }
}

async function createDocument(values) {
  const employee = employeeById(drawer?.type === 'employee' ? drawer.id : page === 'employee-detail' ? record?.id : null);
  if (!employee || !values.issueDate) return;
  const type = values.type;
  const expiresOn = values.expiresOn || addYears(values.issueDate, 2);
  if (expiresOn < values.issueDate) { showToast('O vencimento não pode ser anterior à emissão.'); return; }
  const isTraining = /^NR[-\s]?\d/i.test(type) || /altura/i.test(type);
  try {
    await apiRequest(`/employees/${employee.id}/documents`, { method: 'POST', body: {
      documentType: type, issueDate: values.issueDate, expiresOn: values.expiresOn || null, isTraining,
    } });
    showDocumentForm = false; await loadRemoteData(); renderDrawer(); showToast('Documento criado no Gestão SST. O Google Drive não foi modificado.');
  } catch (error) { reportApiError(error); }
}

async function loadDriveStatus() {
  const target = document.querySelector('#drive-status');
  if (!target) return;
  try {
    const status = await apiRequest('/drive/status');
    const headerStatus = document.querySelector('.connection-state span');
    if (headerStatus) headerStatus.textContent = status.connected ? 'Drive conectado · somente leitura' : 'Drive não conectado';
    target.innerHTML = status.connected
      ? '<h3>Drive conectado</h3><small>Permissão somente leitura. Você pode consultar pastas e abrir arquivos.</small>'
      : `<h3>Drive ${status.configured ? 'desconectado' : 'aguardando configuração'}</h3><small>${status.configured ? 'Um administrador precisa conectar a conta Google da empresa.' : 'Configure OAuth do Google no ambiente da API para habilitar a conexão.'}</small>`;
    document.querySelector('[data-action="connect-drive"]')?.toggleAttribute('hidden', !status.configured);
    document.querySelector('[data-action="disconnect-drive"]')?.toggleAttribute('hidden', !status.connected);
    if (status.connected) loadDriveFolder(drawer?.folderId || 'root', drawer?.folderName || 'Meu Drive', drawer?.sharedWithMe || false);
    else {
      const files = document.querySelector('#drive-files');
      if (files) files.innerHTML = '<p class="settings-note">Conecte uma conta para consultar os arquivos.</p>';
    }
  } catch (error) { target.innerHTML = `<h3>Não foi possível verificar a conexão</h3><small>${escapeHtml(error.message)}</small>`; }
}

safeLoadDriveStatus();

async function loadDriveFolder(folderId = 'root', folderName = 'Meu Drive', sharedWithMe = false, fromHistory = false) {
  const target = document.querySelector('#drive-files');
  if (!target) return;
  const currentFolderId = drawer?.folderId || 'root';
  if (drawer?.type === 'drive-info' && currentFolderId !== folderId && !fromHistory) {
    drawer.folderTrail ||= [];
    if (folderId === 'root') drawer.folderTrail.length = 0;
    else if (drawer.folderTrail.at(-1)?.id !== folderId && currentFolderId !== (drawer.folderTrail.at(-1)?.id || 'root')) {
      drawer.folderTrail.push({ id: currentFolderId, name: drawer.folderName || 'Meu Drive', sharedWithMe: drawer.sharedWithMe || false });
    }
  }
  target.innerHTML = '<p class="settings-note">Carregando itens do Drive…</p>';
  try {
    const sharedParam = sharedWithMe && folderId === 'root' ? '&sharedWithMe=true' : '';
    const result = await apiRequest(`/drive/files?folderId=${encodeURIComponent(folderId)}${sharedParam}`);
      target.innerHTML = result.files?.length ? result.files.map((file) => {
      const isFolder = file.mimeType === 'application/vnd.google-apps.folder';
      const modified = file.modifiedTime ? new Date(file.modifiedTime).toLocaleDateString('pt-BR') : '';
      return `<article class="drive-file-row"><span class="drive-file-icon">${isFolder ? '▰' : '▤'}</span><span class="drive-file-copy"><strong>${escapeHtml(file.name || 'Sem nome')}</strong><small>${isFolder ? 'Pasta' : escapeHtml(file.mimeType || 'Arquivo')}${modified ? ` · Atualizado ${escapeHtml(modified)}` : ''}</small></span>${isFolder
        ? `<button class="button button-light" data-action="drive-open-folder" data-id="${escapeHtml(file.id)}" data-value="${escapeHtml(file.name)}">Abrir</button>${driveFolderLink(file.id, 'Abrir no Drive', 'button button-light')}`
        : file.webViewLink ? `<a class="button button-light" href="${escapeHtml(file.webViewLink)}" target="_blank" rel="noopener noreferrer">Visualizar</a>` : '<span class="settings-note">Sem link disponível</span>'}</article>`;
    }).join('') : '<p class="settings-note">Nenhum item encontrado nesta pasta.</p>';
    const title = document.querySelector('.drive-browser-toolbar strong');
    if (title) title.textContent = folderName;
    const directFolderLink = document.querySelector('#drive-current-folder-link');
    if (directFolderLink) {
      directFolderLink.href = driveFolderUrl(folderId);
      directFolderLink.hidden = folderId === 'root';
    }
    const back = document.querySelector('[data-action="drive-back"]');
    if (back) {
      back.toggleAttribute('hidden', !(drawer?.folderTrail?.length));
    }
    if (drawer?.type === 'drive-info') {
      Object.assign(drawer, { folderId, folderName, sharedWithMe });
    }
  } catch (error) { target.innerHTML = `<p class="settings-note">${escapeHtml(error.message)}</p>`; }
}

async function searchDriveFiles(query) {
  const target = document.querySelector('#drive-files');
  if (!target) return;
  target.innerHTML = '<p class="settings-note">Buscando no Drive…</p>';
  try {
    const result = await apiRequest(`/drive/search?q=${encodeURIComponent(query)}`);
    target.innerHTML = result.files?.length ? result.files.map((file) => { const isFolder = file.mimeType === 'application/vnd.google-apps.folder'; return `<article class="drive-file-row"><span class="drive-file-icon">${isFolder ? '▰' : '▤'}</span><span class="drive-file-copy"><strong>${escapeHtml(file.name || 'Sem nome')}</strong><small>${escapeHtml(file.mimeType || 'Arquivo')}</small></span>${isFolder ? driveFolderLink(file.id, 'Abrir no Drive', 'button button-light') : file.webViewLink ? `<a class="button button-light" href="${escapeHtml(file.webViewLink)}" target="_blank" rel="noopener noreferrer">Visualizar</a>` : '<span class="settings-note">Sem link disponível</span>'}</article>`; }).join('') : '<p class="settings-note">Nenhum resultado encontrado.</p>';
  } catch (error) { target.innerHTML = `<p class="settings-note">${escapeHtml(error.message)}</p>`; }
}

async function connectDrive() {
  try { const { url } = await apiRequest('/drive/connect'); window.location.assign(url); }
  catch (error) { reportApiError(error); }
}

async function loadGmailStatus() {
  const target = document.querySelector('#gmail-connection-status');
  if (!target) return;
  try {
    const status = await apiRequest('/gmail/status');
    gmailConnected = Boolean(status.connected);
    const label = document.querySelector('#gmail-connection-label');
    if (label) label.textContent = status.connected ? 'GMAIL CONECTADO' : 'GMAIL NÃO CONECTADO';
    target.querySelector('h3').textContent = status.connected ? 'Gmail conectado' : status.configured ? 'Gmail pronto para conectar' : 'Aguardando configuração do OAuth';
    const accountEmail = target.querySelector('[data-gmail-account-email]');
    if (accountEmail) {
      accountEmail.hidden = !status.connected;
      accountEmail.textContent = status.accountEmail
        ? `Conta conectada: ${status.accountEmail}`
        : 'Conta conectada sem endereço identificado. Reconecte o Gmail para exibi-lo.';
    }
    target.querySelector('small').textContent = status.connected
      ? 'Conta autorizada; nenhum aviso automático foi ativado.'
      : status.configured ? 'A conexão solicitará somente a permissão de envio.' : 'Configure GOOGLE_GMAIL_REDIRECT_URI no Vercel e no Google Cloud.';
    const connectButton = target.querySelector('[data-action="connect-gmail"]');
    if (connectButton) {
      connectButton.hidden = !status.configured || (status.connected && Boolean(status.accountEmail));
      connectButton.textContent = status.connected ? 'Reconectar meu Gmail' : 'Conectar meu Gmail';
    }
    target.querySelector('[data-action="disconnect-gmail"]')?.toggleAttribute('hidden', !status.connected);
    updateGmailTestButton();
    refreshManualSummaryButton();
  } catch (error) {
    gmailConnected = false;
    updateGmailTestButton();
    refreshManualSummaryButton();
    const heading = target.querySelector('h3');
    if (heading) heading.textContent = `Não foi possível consultar o Gmail: ${error.message}`;
  }
}

async function connectGmail() {
  try { const { url } = await apiRequest('/gmail/connect'); window.location.assign(url); }
  catch (error) { reportApiError(error); }
}

async function disconnectGmail() {
  if (!window.confirm('Desconectar seu Gmail pessoal deste usuário? Os demais usuários não serão afetados.')) return;
  try { await apiRequest('/gmail/connection', { method: 'DELETE' }); await loadGmailStatus(); showToast('Seu Gmail foi desconectado.'); }
  catch (error) { reportApiError(error); }
}

async function sendGmailTest(button) {
  const input = document.querySelector('[name="testRecipient"]');
  if (!input?.reportValidity()) return;
  button.disabled = true;
  try {
    const result = await apiRequest('/gmail/status', { method: 'POST', body: { recipient: input.value.trim() } });
    showToast(`E-mail de teste enviado para ${result.recipient}.`);
  } catch (error) {
    reportApiError(error);
  } finally {
    if (button.isConnected) updateGmailTestButton();
  }
}

async function sendGmailSummary(button) {
  const scanState = manualSummaryScanState();
  if (!scanState.ready) { showToast(scanState.message); return; }
  if (button.disabled || button.dataset.sending === 'true') return;
  button.dataset.sending = 'true';
  button.disabled = true;
  button.textContent = 'Enviando resumo…';
  try {
    const result = await apiRequest('/gmail/send', { method: 'POST', body: { driveDocuments: scannedDriveDocumentsForSummary() } });
    showToast(`Resumo enviado para ${result.recipientCount} destinatário(s), com ${result.documentCount} documento(s).`);
  } catch (error) {
    reportApiError(error);
  } finally {
    if (button.isConnected) {
      button.dataset.sending = 'false';
      button.textContent = 'Enviar resumo agora';
      refreshManualSummaryButton();
    }
  }
}

function updateGmailTestButton() {
  const input = document.querySelector('[name="testRecipient"]');
  const button = document.querySelector('[data-action="send-gmail-test"]');
  if (!button) return;
  button.disabled = !gmailConnected || !input?.value.trim() || !input.checkValidity();
}

async function disconnectDrive() {
  if (!window.confirm('Remover a conexão de consulta ao Google Drive? Nenhum item será alterado.')) return;
  try { await apiRequest('/drive/connection', { method: 'DELETE' }); await loadDriveStatus(); showToast('Google Drive desconectado.'); }
  catch (error) { reportApiError(error); }
}

async function saveExpiry(id) {
  const document = data.documents.find((item) => item.id === id);
  const newDate = expiryDrafts[id];
  if (!document || !newDate) { showToast('Escolha uma data de vencimento.'); return; }
  if (newDate < document.issueDate) { showToast('O vencimento não pode ser anterior à emissão.'); return; }
  try {
    await apiRequest(`/documents/${id}/expiry`, { method: 'PATCH', body: { expiresOn: newDate } });
    delete expiryDrafts[id]; await loadRemoteData(); renderDrawer(); showToast('Validade ajustada no PostgreSQL.');
  } catch (error) { reportApiError(error); }
}

async function saveCompanyIgnore(input, ignored) {
  if (!canManageRecords) return;
  const { kind, id, folderId } = input.dataset;
  const previous = input.dataset.previous === 'true';
  try {
    if (kind === 'drive') {
      const assignment = await apiRequest('/drive/contractor-folders', {
        method: 'PUT', body: { companyFolderId: folderId, type: 'ignore', ignored },
      });
      driveCompanyView.assignments = { ...driveCompanyView.assignments, ...assignment };
      driveCompanyView.ignored = Boolean(assignment.ignored);
      const ignoredIds = new Set(driveContractorFolders.ignoredFolderIds || []);
      if (ignored) ignoredIds.add(folderId); else ignoredIds.delete(folderId);
      driveContractorFolders.ignoredFolderIds = [...ignoredIds];
      linkDriveFoldersToCompanies();
      driveEmployeeDirectory.employees = driveEmployeeDirectory.employees.map((employee) => employee.companyFolderId === folderId ? { ...employee, ignored } : employee);
      render();
      void refreshDriveCompanyAfterConfigChange(folderId);
    } else {
      const company = companyById(id);
      if (!company) throw new Error('Empreiteira não encontrada.');
      await apiRequest(`/contractors/${id}/ignored`, { method: 'PATCH', body: { ignored } });
      company.ignored = ignored;
      render();
    }
    showToast(ignored ? 'Empreiteira marcada como ignorada.' : 'Empreiteira voltou para sua situação normal.');
  } catch (error) {
    input.checked = previous;
    reportApiError(error);
  }
}

async function saveWorkIgnore(input, ignored) {
  if (!canManageRecords) return;
  const previous = input.dataset.previous === 'true';
  try {
    const result = await apiRequest('/drive/work-folders', {
      method: 'PUT', body: { workFolderId: driveWorkView.workRootId, ignored },
    });
    driveWorkView.ignored = Boolean(result.ignored);
    const ignoredIds = new Set(driveWorksDirectory.ignoredFolderIds || []);
    if (result.ignored) ignoredIds.add(driveWorkView.workRootId);
    else ignoredIds.delete(driveWorkView.workRootId);
    driveWorksDirectory.ignoredFolderIds = [...ignoredIds];
    render();
    showToast(result.ignored ? 'Obra marcada como ignorada.' : 'Obra voltou para sua situação normal.');
  } catch (error) {
    input.checked = previous;
    reportApiError(error);
  }
}

async function saveDriveRecordWorkCount(workCount) {
  if (!canManageRecords || !Number.isInteger(workCount) || workCount < 1 || workCount > 4) return;
  try {
    const result = await apiRequest('/drive/work-folders', {
      method: 'PUT', body: { workFolderId: driveWorkView.workRootId, type: 'work-count', workCount },
    });
    driveWorkView.workCount = Number(result.workCount) || workCount;
    driveWorkView.workFolders = result.workFolders || driveWorkView.workFolders || [];
    for (const key of ['folders', 'archivedFolders']) {
      driveWorksDirectory[key] = (driveWorksDirectory[key] || []).map((work) => work.id === driveWorkView.workRootId
        ? { ...work, workCount: driveWorkView.workCount, workFolders: driveWorkView.workFolders }
        : work);
    }
    render();
    showToast(`Quantidade de obras definida: ${driveWorkView.workCount}.`);
  } catch (error) {
    reportApiError(error);
  }
}

async function saveDriveSubworkFolder(workIndex, folderId) {
  if (!canManageRecords || !Number.isInteger(workIndex) || workIndex < 1 || workIndex > 4) return;
  try {
    const result = await apiRequest('/drive/work-folders', {
      method: 'PUT', body: { workFolderId: driveWorkView.workRootId, type: 'work-folder', workIndex, folderId },
    });
    driveWorkView.workFolders = Array.isArray(result.workFolders) ? result.workFolders : [];
    for (const key of ['folders', 'archivedFolders']) {
      driveWorksDirectory[key] = (driveWorksDirectory[key] || []).map((work) => work.id === driveWorkView.workRootId
        ? { ...work, workFolders: driveWorkView.workFolders, workCount: Number(result.workCount) || work.workCount || 1 }
        : work);
    }
    render();
    showToast(folderId ? `Pasta selecionada para a Obra ${workIndex}.` : `Pasta removida da Obra ${workIndex}.`);
  } catch (error) {
    reportApiError(error);
  }
}

async function saveDriveReportFolder(workIndex, folderId) {
  if (!canManageRecords || !Number.isInteger(workIndex) || workIndex < 1 || workIndex > 4) return;
  try {
    const result = await apiRequest('/drive/work-folders', {
      method: 'PUT', body: { workFolderId: driveWorkView.workRootId, type: 'report-folder', workIndex, folderId },
    });
    driveWorkView.workFolders = Array.isArray(result.workFolders) ? result.workFolders : [];
    for (const key of ['folders', 'archivedFolders']) {
      driveWorksDirectory[key] = (driveWorksDirectory[key] || []).map((work) => work.id === driveWorkView.workRootId
        ? { ...work, workFolders: driveWorkView.workFolders, workCount: Number(result.workCount) || work.workCount || 1 }
        : work);
    }
    render();
    showToast(folderId ? `Pasta de relatórios selecionada para a Obra ${workIndex}.` : `Pasta de relatórios removida da Obra ${workIndex}.`);
  } catch (error) {
    reportApiError(error);
  }
}

async function toggleCompany(id) {
  const company = companyById(id);
  if (!company) return;
  const activeEmployees = data.employees.filter((employee) => employee.companyId === id && employee.status === 'active').length;
  const status = company.status === 'active' ? 'inactive' : 'active';
  try {
    await apiRequest(`/contractors/${id}/status`, { method: 'PATCH', body: { status } });
    await loadRemoteData();
    showToast(status === 'inactive'
      ? `Empreiteira desligada; ${activeEmployees} colaborador(es) também foram desligados.`
      : 'Empreiteira reativada. Reative os colaboradores individualmente.');
  } catch (error) { reportApiError(error); }
}

async function deleteCompany(id) {
  const company = companyById(id);
  if (!company) return;
  const employees = data.employees.filter((employee) => employee.companyId === id);
  const documents = data.documents.filter((document) => employees.some((employee) => employee.id === document.employeeId));
  const warning = employees.length || documents.length
    ? ` Isso também excluirá ${employees.length} colaborador(es), ${documents.length} documento(s) e o histórico desses vínculos.`
    : '';
  if (!window.confirm(`Excluir permanentemente a empreiteira “${company.name}”?${warning} Essa ação não pode ser desfeita.`)) return;
  try {
    await apiRequest(`/contractors/${id}`, { method: 'DELETE' });
    page = 'companies'; record = null; drawer = null; drawerReturn = null;
    await loadRemoteData(); render(); showToast('Empreiteira excluída.');
  } catch (error) { reportApiError(error); }
}

async function deleteEmployee(id) {
  const employee = employeeById(id);
  if (!employee) return;
  const docs = docsForEmployee(id);
  if (!window.confirm(`Excluir permanentemente ${employee.fullName}? Isso também excluirá ${docs.length} documento(s) e o histórico de empreiteiras. Essa ação não pode ser desfeita.`)) return;
  try {
    await apiRequest(`/employees/${id}`, { method: 'DELETE' });
    if (page === 'employee-detail' && record?.id === id) backFromRecord();
    drawer = null; drawerReturn = null;
    await loadRemoteData(); render(); showToast('Colaborador e dados vinculados excluídos.');
  } catch (error) { reportApiError(error); }
}

async function deleteDocument(id) {
  const item = data.documents.find((document) => document.id === id);
  if (!item || !window.confirm(`Excluir permanentemente o documento “${item.type}”? Essa ação não pode ser desfeita.`)) return;
  try {
    await apiRequest(`/documents/${id}`, { method: 'DELETE' });
    await loadRemoteData();
    if (drawer?.type === 'employee') renderDrawer();
    else render();
    showToast('Documento excluído.');
  } catch (error) { reportApiError(error); }
}

async function toggleEmployee(id) {
  const employee = employeeById(id);
  if (!employee) return;
  const status = employee.status === 'active' ? 'inactive' : 'active';
  try {
    await apiRequest(`/employees/${id}/status`, { method: 'PATCH', body: { status } });
    await loadRemoteData();
    showToast(status === 'active' ? 'Colaborador reativado.' : 'Colaborador desligado. Histórico e documentos foram preservados.');
  } catch (error) { reportApiError(error); }
}

async function transferEmployee(id, trigger) {
  const employee = employeeById(id);
  const target = trigger?.closest('.transfer-controls')?.querySelector('select')?.value
    || document.querySelector('#transfer-target')?.value;
  if (!employee || !target) { showToast('Selecione a nova empreiteira.'); return; }
  const currentCompanyId = employee.companyId;
  if (currentCompanyId === target) { showToast('O colaborador já está nessa empreiteira.'); return; }
  try {
    await apiRequest(`/employees/${id}/transfer`, { method: 'POST', body: { contractorId: target } });
    await loadRemoteData(); showToast('Transferência registrada; histórico e documentos foram preservados.');
  } catch (error) { reportApiError(error); }
}

async function loadNotificationsSettings() {
  const form = document.querySelector('[data-form="notifications"]');
  if (!form || !canManageNotifications) return;
  try {
    const status = await apiRequest('/gmail/status');
    const settings = status.notifications;
    if (!settings) throw new Error('A API não retornou as preferências de aviso.');
    data.notifications = { ...data.notifications, ...settings, recipients: (settings.recipients || []).join(', ') };
    const recipients = form.querySelector('[data-recipient-fields]');
    if (recipients) recipients.innerHTML = notificationRecipientFieldsMarkup(settings.recipients || []);
    form.elements.subject.value = data.notifications.subject;
    form.elements.intro.value = data.notifications.intro;
    if (form.elements.daysBefore) form.elements.daysBefore.value = String(data.notifications.daysBefore);
    if (form.elements.frequency) form.elements.frequency.value = data.notifications.frequency;
    if (form.elements.sendTime) form.elements.sendTime.value = data.notifications.sendTime || '09:00';
    const disabledDays = Array.isArray(data.notifications.disabledDays) ? data.notifications.disabledDays.map(Number) : [0, 6];
    form.querySelectorAll('[data-action="toggle-notification-day"]').forEach((marker) => {
      const isBlocked = disabledDays.includes(Number(marker.dataset.day));
      marker.setAttribute('aria-pressed', String(isBlocked));
      marker.classList.toggle('blocked', isBlocked);
      marker.querySelector('small').textContent = isBlocked ? 'Sem envio' : 'Envia';
    });
    if (form.elements.enabled) form.elements.enabled.checked = Boolean(data.notifications.enabled);
    const button = form.querySelector('[type="submit"]');
    if (button) button.textContent = data.notifications.enabled ? 'Salvar configurações' : 'Salvar configurações';
  } catch (error) { showToast(`Não foi possível carregar as preferências de aviso: ${error.message}`); }
}

async function saveNotifications(values, form) {
  if (!canManageNotifications) { showToast('Somente administradores e gestores podem salvar a mensagem dos avisos.'); return; }
  const next = {
    recipients: [...form.querySelectorAll('[name="recipient"]')].map((input) => input.value.trim()).filter(Boolean),
    subject: String(values.subject || '').trim(), intro: String(values.intro || '').trim(),
  };
  if (isAdmin) Object.assign(next, {
    enabled: Boolean(form.elements.enabled?.checked),
    daysBefore: [7, 14, 30, 60, 90].includes(Number(values.daysBefore)) ? Number(values.daysBefore) : 60,
    frequency: values.frequency === 'daily' ? 'daily' : 'weekly',
    sendTime: values.sendTime || '09:00',
    disabledDays: [...form.querySelectorAll('[data-action="toggle-notification-day"][aria-pressed="true"]')].map((marker) => Number(marker.dataset.day)),
  });
  try {
    const saved = await apiRequest('/gmail/status', { method: 'PUT', body: next });
    data.notifications = { ...saved, recipients: saved.recipients.join(', ') };
    persist(); drawer = null; render();
    showToast(isAdmin ? (saved.enabled ? 'Avisos automáticos ativados.' : 'Configurações de aviso salvas; envio automático desligado.') : 'Mensagem dos avisos atualizada.');
  } catch (error) { reportApiError(error); }
}

async function updateProfile(values) {
  const fullName = String(values.fullName || '').trim();
  if (!fullName) { showToast('Informe seu nome.'); return; }
  try {
    const { user } = await apiRequest('/auth/profile', { method: 'PATCH', body: { fullName } });
    loggedInUser = user;
    const display = document.querySelector('.signed-user > span:nth-child(2)');
    if (display) {
      display.querySelector('strong').textContent = user.fullName;
      display.querySelector('small').textContent = user.email;
    }
    const avatar = document.querySelector('.signed-user .avatar');
    if (avatar) avatar.textContent = initials(user.fullName);
    render();
    showToast('Perfil atualizado.');
  } catch (error) { reportApiError(error); }
}

async function endOtherSessions() {
  if (!window.confirm('Encerrar as outras sessões desta conta? Você continuará conectado neste navegador.')) return;
  try {
    const { ended } = await apiRequest('/auth/sessions', { method: 'DELETE' });
    settingsDataLoaded = false;
    await loadSettingsData(true);
    showToast(`${ended} outra(s) sessão(ões) encerrada(s).`);
  } catch (error) { reportApiError(error); }
}

function resetDemo() {
  if (!window.confirm('Restaurar os dados de exemplo? As alterações feitas neste navegador serão apagadas.')) return;
  data = initialState(); employeeFilters = { search: '', companyId: '', status: 'active-pj', documentState: '', validity: 'attention' }; employeePage = 1;
  companyFilters = { search: '', status: 'active' }; showCompanyForm = false; showEmployeeForm = false; showDocumentForm = false;
  persist(); drawer = null; drawerReturn = null; record = null; openDocumentFolders = new Set(); page = 'home'; render(); showToast('Exemplos restaurados.');
}

if (window.location.hash === '#drive-connected' || window.location.hash === '#drive-error') {
  const connected = window.location.hash === '#drive-connected';
  history.replaceState(null, '', window.location.pathname + window.location.search);
  drawer = { type: 'drive-info', folderId: 'root', folderName: 'Meu Drive', parentFolderId: '' };
  renderDrawer(); loadDriveStatus();
  showToast(connected ? 'Google Drive conectado com sucesso.' : 'Não foi possível conectar o Google Drive.');
}

if (window.location.hash === '#gmail-connected' || window.location.hash === '#gmail-error') {
  const connected = window.location.hash === '#gmail-connected';
  history.replaceState(null, '', `${window.location.pathname}${window.location.search}`);
  if (connected) showToast('Gmail conectado para envio. Os avisos automáticos continuam desligados.');
  else showToast('Não foi possível conectar o Gmail. Confira o OAuth configurado no Google Cloud.');
  page = 'gmail-settings';
  drawer = null;
  render();
  loadGmailStatus();
  loadNotificationsSettings();
}

render();
loadRemoteData().then(() => {
  if (page === 'gmail-settings') { loadGmailStatus(); loadNotificationsSettings(); }
}).catch(reportApiError);
