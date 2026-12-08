const loginForm = document.querySelector('#login-form');
const loginError = document.querySelector('#login-error');
const authScreen = document.querySelector('#auth-screen');
const authDialogRoot = document.querySelector('#auth-dialog-root');
const appShell = document.querySelector('#app-shell');
const demoBanner = document.querySelector('#demo-banner');
let appLoaded = false;
let loggedInUser = null;

const escapeHtml = (value = '') => String(value).replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);

async function request(path, options = {}) {
  const response = await fetch(`/api${path}`, {
    ...options,
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });
  const payload = response.status === 204 ? null : await response.json().catch(() => null);
  if (!response.ok) throw new Error(payload?.error || `Falha na API (${response.status}).`);
  return payload;
}

function enterApp(user) {
  loggedInUser = user;
  document.body.dataset.userRole = user.role;
  authScreen.hidden = true;
  appShell.hidden = false;
  demoBanner.hidden = false;
  demoBanner.dataset.status = 'loading';
  const statusText = document.querySelector('#demo-status-text');
  const statusDetails = document.querySelector('#demo-status-details');
  if (statusText) statusText.textContent = 'Conectando ao PostgreSQL…';
  if (statusDetails) statusDetails.textContent = '';
  const addUserButton = document.querySelector('[data-auth-action="add-user"]');
  if (addUserButton) addUserButton.hidden = user.role !== 'admin';
  const manageUsersButton = document.querySelector('[data-auth-action="manage-users"]');
  if (manageUsersButton) manageUsersButton.hidden = user.role !== 'admin';
  const driveButton = document.querySelector('.button-drive');
  if (driveButton) driveButton.hidden = user.role !== 'admin';
  const driveStatus = document.querySelector('.connection-state');
  if (driveStatus) driveStatus.hidden = user.role !== 'admin';
  const display = document.querySelector('.signed-user > span:nth-child(2)');
  if (display) {
    display.querySelector('strong').textContent = user.fullName;
    display.querySelector('small').textContent = user.email;
  }
  const avatar = document.querySelector('.signed-user .avatar');
  if (avatar) avatar.textContent = user.fullName.trim().split(/\s+/).slice(0, 2).map((part) => part[0] || '').join('').toUpperCase();
  if (!appLoaded) {
    appLoaded = true;
    const script = document.createElement('script');
    script.src = './app.js';
    script.onerror = () => { window.alert('Não foi possível carregar a aplicação. Atualize a página.'); };
    document.body.append(script);
  }
}

function showLogin(message = '') {
  appShell.hidden = true;
  demoBanner.hidden = true;
  authScreen.hidden = false;
  loginError.textContent = message;
}

loginForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const button = loginForm.querySelector('button[type="submit"]');
  const formData = new FormData(loginForm);
  button.disabled = true;
  button.textContent = 'Entrando…';
  loginError.textContent = '';
  try {
    const result = await request('/auth/login', { method: 'POST', body: {
      email: formData.get('email'), password: formData.get('password'),
    } });
    loginForm.reset();
    enterApp(result.user);
  } catch (error) {
    loginError.textContent = error.message || 'Não foi possível entrar.';
  } finally {
    button.disabled = false;
    button.textContent = 'Entrar';
  }
});

document.addEventListener('click', async (event) => {
  const action = event.target.closest('[data-auth-action]')?.dataset.authAction;
  if (action === 'logout') {
    try { await request('/auth/logout', { method: 'POST' }); }
    finally { window.location.reload(); }
  }
  if (action === 'add-user') openAddUserDialog();
  if (action === 'manage-users') openUserManagementDialog();
  if (action === 'edit-user') openEditUserDialog(event.target.closest('[data-user-id]')?.dataset.userId);
  if (action === 'delete-user') deleteUser(event.target.closest('[data-user-id]')?.dataset.userId, event.target.closest('[data-user-id]'));
  if (action === 'save-user-role') saveUserRole(event.target.closest('[data-user-id]')?.dataset.userId, event.target.closest('[data-user-id]'));
  if (action === 'change-password') openChangePasswordDialog();
  if (event.target.matches('[data-close-auth-dialog]')) authDialogRoot.innerHTML = '';
});

async function openUserManagementDialog() {
  authDialogRoot.innerHTML = '<div class="auth-dialog-backdrop" data-close-auth-dialog><section class="auth-dialog"><h2>Contas do sistema</h2><p class="auth-description">Carregando usuários…</p></section></div>';
  try {
    const users = await request('/auth/users');
    authDialogRoot.innerHTML = `<div class="auth-dialog-backdrop" data-close-auth-dialog><section class="auth-dialog" aria-labelledby="users-title">
      <button class="auth-dialog-close" type="button" aria-label="Fechar" data-close-auth-dialog>×</button>
      <p class="auth-eyebrow">ACESSO DA EQUIPE</p><h2 id="users-title">Contas do sistema</h2>
      <p class="auth-description">Defina o nível de acesso de cada pessoa.</p>
      <div class="user-management-list">${users.map((user) => `<div class="user-management-row"><span><strong>${escapeHtml(user.full_name)}</strong><small>${escapeHtml(user.email)}${user.id === loggedInUser?.id ? ' · Você (administrador)' : ''}</small><select aria-label="Nível de acesso de ${escapeHtml(user.full_name)}" data-user-role-select ${user.id === loggedInUser?.id ? 'disabled' : ''}><option value="admin" ${user.role === 'admin' ? 'selected' : ''}>Administrador</option><option value="manager" ${user.role === 'manager' ? 'selected' : ''}>Gestor</option><option value="viewer" ${user.role === 'viewer' ? 'selected' : ''}>Consulta</option></select></span>${user.id === loggedInUser?.id ? '' : `<div class="user-management-actions"><button class="button button-light button-small" type="button" data-auth-action="edit-user" data-user-id="${user.id}">Editar</button><button class="button button-light button-small" type="button" data-auth-action="save-user-role" data-user-id="${user.id}">Salvar nível</button><button class="button button-danger button-small" type="button" data-auth-action="delete-user" data-user-id="${user.id}">Excluir</button></div>`}</div>`).join('') || '<p class="auth-description">Nenhuma conta encontrada.</p>'}</div>
    </section></div>`;
  } catch (error) {
    authDialogRoot.innerHTML = `<div class="auth-dialog-backdrop" data-close-auth-dialog><section class="auth-dialog"><button class="auth-dialog-close" type="button" aria-label="Fechar" data-close-auth-dialog>×</button><h2>Contas do sistema</h2><p class="auth-error">${escapeHtml(error.message || 'Não foi possível carregar as contas.')}</p></section></div>`;
  }
}

async function openEditUserDialog(id) {
  if (!id) return;
  try {
    const users = await request('/auth/users');
    const user = users.find((item) => item.id === id);
    if (!user) throw new Error('Conta não encontrada.');
    authDialogRoot.innerHTML = `<div class="auth-dialog-backdrop" data-close-auth-dialog><form class="auth-dialog" id="edit-user-form" data-user-id="${user.id}" aria-labelledby="edit-user-title">
      <button class="auth-dialog-close" type="button" aria-label="Fechar" data-close-auth-dialog>×</button>
      <p class="auth-eyebrow">ACESSO DA EQUIPE</p><h2 id="edit-user-title">Editar usuário</h2>
      <p class="auth-description">Atualize os dados da conta. Deixe a senha vazia para mantê-la.</p>
      <label for="edit-user-name">Nome</label><input id="edit-user-name" name="fullName" autocomplete="name" maxlength="120" value="${escapeHtml(user.full_name)}" required />
      <label for="edit-user-email">Gmail / e-mail</label><input id="edit-user-email" name="email" type="email" autocomplete="email" maxlength="254" value="${escapeHtml(user.email)}" required />
      <label for="edit-user-password">Nova senha (opcional)</label><input id="edit-user-password" name="password" type="password" minlength="12" maxlength="128" autocomplete="new-password" />
      <small class="auth-help">A senha deve ter pelo menos 12 caracteres. Ao redefini-la, as sessões atuais desse usuário serão encerradas.</small>
      <p class="auth-error" id="edit-user-error" role="alert"></p><button class="auth-submit" type="submit">Salvar alterações</button>
    </form></div>`;
    const form = document.querySelector('#edit-user-form');
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      const button = form.querySelector('button[type="submit"]');
      const fields = new FormData(form);
      const password = String(fields.get('password') || '');
      const errorBox = form.querySelector('.auth-error');
      if (password && password.length < 12) { errorBox.textContent = 'A senha deve ter pelo menos 12 caracteres.'; return; }
      button.disabled = true;
      button.textContent = 'Salvando…';
      errorBox.textContent = '';
      try {
        await request(`/auth/users/${id}`, { method: 'PATCH', body: {
          fullName: fields.get('fullName'), email: fields.get('email'), ...(password ? { password } : {}),
        } });
        window.showToast?.(password ? 'Dados atualizados; sessões encerradas e senha redefinida.' : 'Dados do usuário atualizados.');
        await openUserManagementDialog();
      } catch (error) {
        errorBox.textContent = error.message || 'Não foi possível atualizar a conta.';
        button.disabled = false;
        button.textContent = 'Salvar alterações';
      }
    });
  } catch (error) {
    window.alert(error.message || 'Não foi possível carregar os dados da conta.');
  }
}

async function deleteUser(id, button) {
  const label = button?.closest('.user-management-row')?.querySelector('small')?.textContent || 'esta conta';
  if (!id || !window.confirm(`Excluir ${label}? A pessoa perderá acesso ao sistema. Essa ação não pode ser desfeita.`)) return;
  try {
    await request(`/auth/users/${id}`, { method: 'DELETE' });
    await openUserManagementDialog();
    window.showToast?.('Conta excluída.');
  } catch (error) {
    window.alert(error.message || 'Não foi possível excluir a conta.');
  }
}

async function saveUserRole(id, button) {
  const role = button?.closest('.user-management-row')?.querySelector('[data-user-role-select]')?.value;
  const label = { admin: 'Administrador', manager: 'Gestor', viewer: 'Consulta' }[role];
  if (!id || !role || !window.confirm(`Alterar o nível desta conta para “${label}”?`)) return;
  try {
    await request(`/auth/users/${id}`, { method: 'PATCH', body: { role } });
    await openUserManagementDialog();
    window.showToast?.('Nível de acesso atualizado.');
  } catch (error) {
    window.alert(error.message || 'Não foi possível alterar o nível de acesso.');
  }
}

function openAddUserDialog() {
  authDialogRoot.innerHTML = `<div class="auth-dialog-backdrop" data-close-auth-dialog>
    <form class="auth-dialog" id="add-user-form" aria-labelledby="add-user-title">
      <button class="auth-dialog-close" type="button" aria-label="Fechar" data-close-auth-dialog>×</button>
      <p class="auth-eyebrow">ACESSO DA EQUIPE</p><h2 id="add-user-title">Adicionar usuário</h2>
      <p class="auth-description">Escolha o nível de acesso da nova conta.</p>
      <label for="new-user-name">Nome</label><input id="new-user-name" name="fullName" autocomplete="name" required />
      <label for="new-user-email">E-mail</label><input id="new-user-email" name="email" type="email" autocomplete="email" required />
      <label for="new-user-password">Senha inicial</label><input id="new-user-password" name="password" type="password" minlength="12" maxlength="128" autocomplete="new-password" required />
      <label for="new-user-role">Nível de acesso</label><select id="new-user-role" name="role"><option value="viewer" selected>Consulta</option><option value="manager">Gestor</option><option value="admin">Administrador</option></select>
      <small class="auth-help">Use pelo menos 12 caracteres e entregue a senha por um canal privado.</small>
      <p class="auth-error" id="add-user-error" role="alert"></p><button class="auth-submit" type="submit">Criar conta</button>
    </form></div>`;
  const form = document.querySelector('#add-user-form');
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const button = form.querySelector('button[type="submit"]');
    const formData = new FormData(form);
    const errorBox = document.querySelector('#add-user-error');
    button.disabled = true;
    button.textContent = 'Criando…';
    errorBox.textContent = '';
    try {
      await request('/auth/users', { method: 'POST', body: {
        fullName: formData.get('fullName'), email: formData.get('email'), password: formData.get('password'), role: formData.get('role'),
      } });
      authDialogRoot.innerHTML = '';
      window.showToast?.('Conta criada. Entregue a senha inicial por um canal privado.');
    } catch (error) {
      errorBox.textContent = error.message || 'Não foi possível criar a conta.';
    } finally {
      if (button.isConnected) { button.disabled = false; button.textContent = 'Criar conta'; }
    }
  });
}

function openChangePasswordDialog() {
  authDialogRoot.innerHTML = `<div class="auth-dialog-backdrop" data-close-auth-dialog>
    <form class="auth-dialog" id="change-password-form" aria-labelledby="change-password-title">
      <button class="auth-dialog-close" type="button" aria-label="Fechar" data-close-auth-dialog>×</button>
      <p class="auth-eyebrow">SEGURANÇA DA CONTA</p><h2 id="change-password-title">Trocar senha</h2>
      <label for="current-password">Senha atual</label><input id="current-password" name="currentPassword" type="password" autocomplete="current-password" required />
      <label for="next-password">Nova senha</label><input id="next-password" name="newPassword" type="password" minlength="12" maxlength="128" autocomplete="new-password" required />
      <label for="confirm-password">Confirme a nova senha</label><input id="confirm-password" name="confirmPassword" type="password" minlength="12" maxlength="128" autocomplete="new-password" required />
      <small class="auth-help">Use pelo menos 12 caracteres. Sua sessão será renovada.</small>
      <p class="auth-error" id="change-password-error" role="alert"></p><button class="auth-submit" type="submit">Salvar nova senha</button>
    </form></div>`;
  const form = document.querySelector('#change-password-form');
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const button = form.querySelector('button[type="submit"]');
    const fields = new FormData(form);
    const errorBox = document.querySelector('#change-password-error');
    const newPassword = String(fields.get('newPassword'));
    if (newPassword !== fields.get('confirmPassword')) {
      errorBox.textContent = 'A confirmação não corresponde à nova senha.';
      return;
    }
    button.disabled = true;
    button.textContent = 'Salvando…';
    errorBox.textContent = '';
    try {
      await request('/auth/password', { method: 'PATCH', body: {
        currentPassword: fields.get('currentPassword'), newPassword,
      } });
      authDialogRoot.innerHTML = '';
      window.showToast?.('Senha alterada. As outras sessões da conta foram encerradas.');
    } catch (error) {
      errorBox.textContent = error.message || 'Não foi possível alterar a senha.';
    } finally {
      if (button.isConnected) { button.disabled = false; button.textContent = 'Salvar nova senha'; }
    }
  });
}

request('/auth/me').then(({ user }) => enterApp(user)).catch((error) => {
  showLogin(error.message === 'Faça login para continuar.' ? '' : error.message);
});

