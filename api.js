// api.js — Toutes les communications avec Google Apps Script (le "pont" vers le Sheet).

const API = {};

function buildUrl(action, params = {}) {
  const url = new URL(window.APP_CONFIG.API_URL);
  url.searchParams.set('action', action);
  Object.entries(params).forEach(([k, v]) => {
    if (v !== undefined && v !== null) url.searchParams.set(k, v);
  });
  return url.toString();
}

async function apiGet(action, params = {}) {
  const res = await fetch(buildUrl(action, params));
  const json = await res.json();
  if (!json.success) throw new Error(json.error || 'Erreur inconnue');
  return json.data;
}

// POST envoyé en text/plain pour éviter le préflight CORS (bloqué par Apps Script)
async function apiPost(action, payload = {}) {
  const res = await fetch(window.APP_CONFIG.API_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({ action, ...payload })
  });
  const json = await res.json();
  if (!json.success) throw new Error(json.error || 'Erreur inconnue');
  return json.data;
}

API.getProducts = () => apiGet('getProducts');
API.getCategories = () => apiGet('getCategories');
API.logSearch = (term, category, employee, resultCount) =>
  apiGet('logSearch', { term, category, employee, resultCount }).catch(() => null); // best-effort, ne bloque jamais l'UI

API.getStats = (token) => apiGet('getStats', { token });
API.getSearchHistory = (token) => apiGet('getSearchHistory', { token });
API.getModificationHistory = (token) => apiGet('getModificationHistory', { token });

API.addProduct = (token, product, adminName) =>
  apiPost('addProduct', { token, adminName, ...product });
API.updateProduct = (token, id, product, adminName) =>
  apiPost('updateProduct', { token, id, adminName, ...product });
API.deleteProduct = (token, id, adminName) =>
  apiPost('deleteProduct', { token, id, adminName });

window.API = API;
