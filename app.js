// app.js — Logique principale : recherche instantanée, mode admin, tableau de bord.

let ALL_PRODUCTS = [];
let ALL_CATEGORIES = [];
let currentCategory = 'ALL';
let adminToken = null; // stocké en mémoire seulement (jamais persistant)
let employeeName = localStorage.getItem('cf_employee_name') || '';
let charts = {};

// ---------- Normalisation pour recherche (sans accents, sans casse) ----------
function normalize(str) {
  return (str || '').toString()
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().trim();
}

function formatPrice(n) {
  return Number(n || 0).toFixed(2).replace('.', ',') + ' $';
}

function escapeHtml(str) {
  const div = document.createElement('div');
  div.textContent = str || '';
  return div.innerHTML;
}

function showToast(message, isError = false) {
  const toast = document.getElementById('toast');
  toast.textContent = message;
  toast.classList.toggle('error', isError);
  toast.classList.add('visible');
  clearTimeout(showToast._t);
  showToast._t = setTimeout(() => toast.classList.remove('visible'), 3200);
}

// ---------- Chargement initial ----------
async function loadData() {
  ALL_PRODUCTS = await API.getProducts();
  ALL_CATEGORIES = await API.getCategories();
}

async function bootstrap() {
  document.getElementById('logoImg').src = 'logo.png';
  document.getElementById('logoImgTop').src = 'logo.png';

  if (!window.APP_CONFIG.API_URL || window.APP_CONFIG.API_URL.includes('COLLE_ICI')) {
    document.getElementById('loadingOverlay').innerHTML =
      `<p style="max-width:340px;text-align:center;">⚠️ L'application n'est pas encore connectée à Google Sheets.<br><br>Ouvre <code>config.js</code> et colle l'URL de ton déploiement Apps Script dans API_URL.</p>`;
    return;
  }

  try {
    await loadData();
  } catch (err) {
    document.getElementById('loadingOverlay').innerHTML =
      `<p style="max-width:340px;text-align:center;color:#D6262E;">Impossible de se connecter à Google Sheets.<br><br>${escapeHtml(err.message)}</p>`;
    return;
  }

  document.getElementById('loadingOverlay').style.display = 'none';

  ensureEmployeeName();
  renderCategoryChips();
  renderSearchResults();
  renderRecentSearches();
  wireEvents();
}

function ensureEmployeeName() {
  if (employeeName) {
    document.getElementById('employeeTag').textContent = `👤 ${employeeName}`;
  } else {
    document.getElementById('employeeTag').textContent = '';
    promptEmployeeName();
  }
}

function promptEmployeeName() {
  const name = window.prompt('Bienvenue! Quel est ton prénom? (pour l\'historique des recherches)');
  if (name && name.trim()) {
    employeeName = name.trim();
    localStorage.setItem('cf_employee_name', employeeName);
    document.getElementById('employeeTag').textContent = `👤 ${employeeName}`;
  }
}

// ================== RECHERCHE EMPLOYÉ ==================

function fuzzyContains(haystack, needle) {
  return normalize(haystack).includes(normalize(needle));
}

function filterProducts(term, category) {
  let results = ALL_PRODUCTS;
  if (category && category !== 'ALL') results = results.filter(p => p.category === category);
  if (term && term.trim()) {
    results = results.filter(p => fuzzyContains(p.name, term) || fuzzyContains(p.category, term));
  }
  return results;
}

function renderCategoryChips() {
  const container = document.getElementById('categoryChips');
  container.innerHTML = '';

  const allChip = document.createElement('div');
  allChip.className = 'chip' + (currentCategory === 'ALL' ? ' active' : '');
  allChip.textContent = 'Toutes les catégories';
  allChip.onclick = () => { currentCategory = 'ALL'; renderSearchResults(); highlightActiveChip(); };
  container.appendChild(allChip);

  ALL_CATEGORIES.forEach(cat => {
    const chip = document.createElement('div');
    chip.className = 'chip' + (currentCategory === cat ? ' active' : '');
    chip.innerHTML = `<span class="dot" style="background:${categoryColorFor(cat)}"></span>${escapeHtml(cat)}`;
    chip.onclick = () => { currentCategory = cat; renderSearchResults(); highlightActiveChip(); };
    container.appendChild(chip);
  });
}

function highlightActiveChip() {
  document.querySelectorAll('#categoryChips .chip').forEach((el, i) => {
    const isAll = i === 0;
    el.classList.toggle('active', isAll ? currentCategory === 'ALL' : el.textContent.trim().includes(currentCategory));
  });
}

const CAT_COLOR_PALETTE = ['#1D6FB8', '#3D3A8C', '#2E8B3D', '#F0A824', '#D6262E', '#D6408C', '#3E7C86', '#8C5E4A'];
function categoryColorFor(catName) {
  let hash = 0;
  for (let i = 0; i < catName.length; i++) hash = catName.charCodeAt(i) + ((hash << 5) - hash);
  return CAT_COLOR_PALETTE[Math.abs(hash) % CAT_COLOR_PALETTE.length];
}

function renderSearchResults() {
  const term = document.getElementById('searchInput').value;
  const results = filterProducts(term, currentCategory);

  document.getElementById('resultsCountLine').textContent = `${results.length} produit${results.length !== 1 ? 's' : ''} affiché${results.length !== 1 ? 's' : ''}`;

  const grid = document.getElementById('resultsGrid');
  const empty = document.getElementById('emptyState');

  if (results.length === 0) {
    grid.innerHTML = '';
    empty.style.display = 'block';
    return;
  }
  empty.style.display = 'none';

  grid.innerHTML = results.slice(0, 200).map(p => `
    <div class="product-card">
      <div class="cat-badge"><span class="dot" style="background:${categoryColorFor(p.category)}"></span>${escapeHtml(p.category)}</div>
      <div class="p-name">${escapeHtml(p.name)}${p.color ? `<span class="p-color" style="background:${escapeHtml(p.color)}" title="${escapeHtml(p.color)}"></span>` : ''}</div>
      <div class="p-price">${formatPrice(p.price)}</div>
    </div>
  `).join('');
}

// ---------- Autocomplete instantané ----------
let searchLogTimer = null;
function handleSearchInput(e) {
  const term = e.target.value;
  renderSearchResults();
  renderAutocomplete(term);

  clearTimeout(searchLogTimer);
  if (term.trim().length >= 2) {
    searchLogTimer = setTimeout(() => {
      const results = filterProducts(term, currentCategory);
      API.logSearch(term.trim(), currentCategory !== 'ALL' ? currentCategory : '', employeeName, results.length);
      addRecentSearch(term.trim());
    }, 700); // se déclenche une fois que l'employé arrête de taper
  }
}

function renderAutocomplete(term) {
  const list = document.getElementById('autocompleteList');
  if (!term || term.trim().length < 1) { list.classList.remove('visible'); list.innerHTML = ''; return; }

  const matches = filterProducts(term, 'ALL').slice(0, 8);
  if (matches.length === 0) { list.classList.remove('visible'); list.innerHTML = ''; return; }

  list.innerHTML = matches.map(p => `
    <div class="autocomplete-item" data-name="${escapeHtml(p.name)}">
      <div><div class="a-name">${escapeHtml(p.name)}</div><div class="a-cat">${escapeHtml(p.category)}</div></div>
      <div class="a-price">${formatPrice(p.price)}</div>
    </div>
  `).join('');
  list.classList.add('visible');

  list.querySelectorAll('.autocomplete-item').forEach(item => {
    item.onclick = () => {
      document.getElementById('searchInput').value = item.dataset.name;
      list.classList.remove('visible');
      renderSearchResults();
      API.logSearch(item.dataset.name, '', employeeName, 1);
      addRecentSearch(item.dataset.name);
    };
  });
}

// ---------- Recherches récentes (locales, par appareil) ----------
function getRecentSearches() {
  try { return JSON.parse(localStorage.getItem('cf_recent_searches') || '[]'); }
  catch { return []; }
}
function addRecentSearch(term) {
  let recent = getRecentSearches().filter(t => normalize(t) !== normalize(term));
  recent.unshift(term);
  recent = recent.slice(0, 6);
  localStorage.setItem('cf_recent_searches', JSON.stringify(recent));
  renderRecentSearches();
}
function renderRecentSearches() {
  const recent = getRecentSearches();
  const container = document.getElementById('recentSearches');
  if (recent.length === 0) { container.innerHTML = ''; return; }
  container.innerHTML = '<span>Récent :</span>' + recent.map(t =>
    `<span class="recent-chip" data-term="${escapeHtml(t)}">${escapeHtml(t)}</span>`
  ).join('');
  container.querySelectorAll('.recent-chip').forEach(chip => {
    chip.onclick = () => {
      document.getElementById('searchInput').value = chip.dataset.term;
      renderSearchResults();
      document.getElementById('autocompleteList').classList.remove('visible');
    };
  });
}

// ================== CONNEXION ADMIN ==================

function openAdminLoginModal() {
  document.getElementById('adminLoginError').textContent = '';
  document.getElementById('adminPasswordInput').value = '';
  document.getElementById('adminLoginModal').classList.add('visible');
  document.getElementById('adminPasswordInput').focus();
}

async function submitAdminLogin() {
  const password = document.getElementById('adminPasswordInput').value;
  if (!password) return;

  try {
    // On valide le mot de passe en tentant un appel protégé (getStats)
    await API.getStats(password);
    adminToken = password;
    document.getElementById('adminLoginModal').classList.remove('visible');
    enterAdminMode();
  } catch (err) {
    document.getElementById('adminLoginError').textContent = 'Mot de passe incorrect.';
  }
}

function enterAdminMode() {
  document.getElementById('employeeView').style.display = 'none';
  document.getElementById('adminView').style.display = 'block';
  document.getElementById('btnAdminLogin').style.display = 'none';
  document.getElementById('btnAdminLogout').style.display = 'inline-block';
  switchAdminTab('dashboard');
}

function exitAdminMode() {
  adminToken = null;
  document.getElementById('employeeView').style.display = 'block';
  document.getElementById('adminView').style.display = 'none';
  document.getElementById('btnAdminLogin').style.display = 'inline-block';
  document.getElementById('btnAdminLogout').style.display = 'none';
}

// ================== ADMIN : NAVIGATION PAR ONGLETS ==================

async function switchAdminTab(tab) {
  document.querySelectorAll('.admin-tab').forEach(t => t.classList.toggle('active', t.dataset.tab === tab));
  document.querySelectorAll('.admin-view').forEach(v => v.classList.remove('active'));
  document.getElementById('adminView-' + tab).classList.add('active');

  if (tab === 'dashboard') await renderAdminDashboard();
  if (tab === 'products') await renderAdminProductsTable();
  if (tab === 'searchHistory') await renderAdminSearchHistory();
  if (tab === 'modHistory') await renderAdminModHistory();
}

// ---------- Tableau de bord admin (avec graphiques) ----------
async function renderAdminDashboard() {
  const stats = await API.getStats(adminToken);

  document.getElementById('dashStatCards').innerHTML = `
    <div class="stat-card"><div class="value">${stats.totalProducts}</div><div class="label">Produits total</div></div>
    <div class="stat-card"><div class="value">${stats.totalCategories}</div><div class="label">Catégories</div></div>
    <div class="stat-card"><div class="value">${stats.searchesToday}</div><div class="label">Recherches aujourd'hui</div></div>
    <div class="stat-card"><div class="value">${stats.searchesWeek}</div><div class="label">Cette semaine</div></div>
    <div class="stat-card"><div class="value">${stats.searchesMonth}</div><div class="label">Ce mois</div></div>
  `;

  document.getElementById('dashTopToday').innerHTML = stats.topToday.map(t =>
    `<li><span>${escapeHtml(t.name)}</span><span>${t.count}×</span></li>`).join('') || '<li>Aucune donnée</li>';
  document.getElementById('dashByEmployee').innerHTML = stats.byEmployee.map(t =>
    `<li><span>${escapeHtml(t.name)}</span><span>${t.count}×</span></li>`).join('') || '<li>Aucune donnée</li>';

  renderChart('chartTopSearches', 'bar', stats.topAllTime.slice(0, 8).map(t => t.name), stats.topAllTime.slice(0, 8).map(t => t.count), 'Recherches');
  renderChart('chartByCategory', 'doughnut', stats.byCategory.map(t => t.name), stats.byCategory.map(t => t.count), 'Recherches par catégorie');
}

function renderChart(canvasId, type, labels, data, label) {
  const ctx = document.getElementById(canvasId);
  if (!ctx) return;
  if (charts[canvasId]) charts[canvasId].destroy();
  charts[canvasId] = new Chart(ctx, {
    type,
    data: {
      labels,
      datasets: [{
        label,
        data,
        backgroundColor: ['#1D6FB8', '#3D3A8C', '#2E8B3D', '#F0A824', '#D6262E', '#D6408C', '#3E7C86', '#8C5E4A']
      }]
    },
    options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: type === 'doughnut' } } }
  });
}

// ---------- Gestion des produits (admin) ----------
async function renderAdminProductsTable() {
  await loadData(); // rafraîchit depuis le Sheet
  const term = document.getElementById('adminProductSearch').value;
  let products = term ? filterProducts(term, 'ALL') : ALL_PRODUCTS;
  products = [...products].sort((a, b) => a.name.localeCompare(b.name, 'fr'));

  document.getElementById('adminProductsBody').innerHTML = products.map(p => `
    <tr>
      <td>${escapeHtml(p.name)}</td>
      <td>${escapeHtml(p.category)}</td>
      <td>${formatPrice(p.price)}</td>
      <td>${p.color ? `<span class="p-color" style="background:${escapeHtml(p.color)}"></span> ${escapeHtml(p.color)}` : ''}</td>
      <td class="table-actions">
        <button class="btn secondary small" data-edit="${p.id}">Modifier</button>
        <button class="btn danger small" data-delete="${p.id}">Supprimer</button>
      </td>
    </tr>
  `).join('') || `<tr><td colspan="5">Aucun produit</td></tr>`;

  document.querySelectorAll('[data-edit]').forEach(btn =>
    btn.onclick = () => openProductModal(parseInt(btn.dataset.edit)));
  document.querySelectorAll('[data-delete]').forEach(btn =>
    btn.onclick = () => {
      if (!confirm('Supprimer ce produit? Cette action est irréversible.')) return;
      deleteProductAction(parseInt(btn.dataset.delete));
    });
}

function openProductModal(id = null) {
  const catSelect = document.getElementById('pf_category');
  catSelect.innerHTML = ALL_CATEGORIES.map(c => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join('')
    + `<option value="__new__">+ Nouvelle catégorie...</option>`;

  document.getElementById('productModalTitle').textContent = id ? 'Modifier le produit' : 'Ajouter un produit';
  document.getElementById('productModal').dataset.editId = id || '';

  let p = { name: '', price: '', category: ALL_CATEGORIES[0] || '', color: '' };
  if (id) {
    const existing = ALL_PRODUCTS.find(x => x.id === id);
    if (existing) p = existing;
  }
  document.getElementById('pf_name').value = p.name;
  document.getElementById('pf_price').value = p.price;
  catSelect.value = p.category;
  document.getElementById('pf_newCategory').value = '';
  document.getElementById('pf_newCategory').style.display = 'none';
  document.getElementById('pf_color').value = p.color || '#6B6355';

  document.getElementById('productModal').classList.add('visible');
}

async function saveProductFromModal() {
  const id = document.getElementById('productModal').dataset.editId;
  const name = document.getElementById('pf_name').value.trim();
  const price = parseFloat(document.getElementById('pf_price').value) || 0;
  let category = document.getElementById('pf_category').value;
  if (category === '__new__') {
    category = document.getElementById('pf_newCategory').value.trim();
  }
  const color = document.getElementById('pf_color').value;

  if (!name || !category) { showToast('Nom et catégorie requis', true); return; }

  try {
    if (id) {
      await API.updateProduct(adminToken, id, { name, price, category, color }, employeeName);
      showToast('Produit modifié.');
    } else {
      await API.addProduct(adminToken, { name, price, category, color }, employeeName);
      showToast('Produit ajouté.');
    }
    document.getElementById('productModal').classList.remove('visible');
    await renderAdminProductsTable();
  } catch (err) {
    showToast(err.message, true);
  }
}

async function deleteProductAction(id) {
  try {
    await API.deleteProduct(adminToken, id, employeeName);
    showToast('Produit supprimé.');
    await renderAdminProductsTable();
  } catch (err) {
    showToast(err.message, true);
  }
}

// ---------- Historique des recherches (admin) ----------
async function renderAdminSearchHistory() {
  const history = await API.getSearchHistory(adminToken);
  document.getElementById('searchHistoryBody').innerHTML = history.slice(0, 300).map(h => `
    <tr><td>${h.date}</td><td>${h.time}</td><td>${escapeHtml(h.term)}</td><td>${escapeHtml(h.category)}</td><td>${escapeHtml(h.employee)}</td><td>${h.resultCount}</td></tr>
  `).join('') || `<tr><td colspan="6">Aucune donnée</td></tr>`;
}

// ---------- Historique des modifications (admin) ----------
async function renderAdminModHistory() {
  const history = await API.getModificationHistory(adminToken);
  document.getElementById('modHistoryBody').innerHTML = history.slice(0, 300).map(h => `
    <tr>
      <td>${h.date}</td><td>${h.time}</td><td>${escapeHtml(h.admin)}</td><td>${escapeHtml(h.action)}</td>
      <td>${escapeHtml(String(h.oldName))} → ${escapeHtml(String(h.newName))}</td>
      <td>${h.oldPrice !== '' ? formatPrice(h.oldPrice) : ''} → ${h.newPrice !== '' ? formatPrice(h.newPrice) : ''}</td>
    </tr>
  `).join('') || `<tr><td colspan="6">Aucune donnée</td></tr>`;
}

// ================== ÉVÉNEMENTS ==================

function wireEvents() {
  document.getElementById('searchInput').addEventListener('input', handleSearchInput);
  document.getElementById('searchInput').addEventListener('focus', (e) => renderAutocomplete(e.target.value));
  document.addEventListener('click', (e) => {
    if (!e.target.closest('.search-bar-wrap')) document.getElementById('autocompleteList').classList.remove('visible');
  });

  document.getElementById('btnAdminLogin').onclick = openAdminLoginModal;
  document.getElementById('btnAdminLogout').onclick = exitAdminMode;
  document.getElementById('btnCancelAdminLogin').onclick = () => document.getElementById('adminLoginModal').classList.remove('visible');
  document.getElementById('btnSubmitAdminLogin').onclick = submitAdminLogin;
  document.getElementById('adminPasswordInput').addEventListener('keydown', e => { if (e.key === 'Enter') submitAdminLogin(); });

  document.querySelectorAll('.admin-tab').forEach(tab => tab.onclick = () => switchAdminTab(tab.dataset.tab));

  document.getElementById('btnAddProduct').onclick = () => openProductModal(null);
  document.getElementById('btnCancelProduct').onclick = () => document.getElementById('productModal').classList.remove('visible');
  document.getElementById('btnSaveProduct').onclick = saveProductFromModal;
  document.getElementById('pf_category').addEventListener('change', (e) => {
    document.getElementById('pf_newCategory').style.display = e.target.value === '__new__' ? 'block' : 'none';
  });
  document.getElementById('adminProductSearch').addEventListener('input', renderAdminProductsTable);

  document.getElementById('employeeTag').onclick = promptEmployeeName;
}

document.addEventListener('DOMContentLoaded', bootstrap);
