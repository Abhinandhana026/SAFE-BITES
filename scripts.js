'use strict';

// ── XSS-safe helper ──────────────────────────────────────────────
function escapeHTML(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#x27;');
}

// ── Storage helpers ──────────────────────────────────────────────
function saveItems() {
  const items = [...document.querySelectorAll('#food-items li')].map(li => ({
    name:     li.dataset.name,
    expiry:   li.dataset.expiry,
    quantity: li.dataset.quantity
  }));
  try {
    localStorage.setItem('safebites_items', JSON.stringify(items));
  } catch (e) {
    console.warn('localStorage unavailable:', e);
  }
}

function loadItems() {
  let saved = [];
  try {
    saved = JSON.parse(localStorage.getItem('safebites_items') || '[]');
  } catch (e) {
    console.warn('Could not parse saved items:', e);
  }
  saved.forEach(item => addItem(item.name, item.expiry, item.quantity, false));
  updateEmptyState();
  updateHeaderStats();
  generateRecipeSuggestions();
}

// ── Compute expiry status ────────────────────────────────────────
function getExpiryInfo(expiryDateStr) {
  const expiry  = new Date(expiryDateStr);
  const today   = new Date();
  today.setHours(0, 0, 0, 0);
  const diffDays = Math.ceil((expiry - today) / (1000 * 3600 * 24));

  let className, statusLabel;

  if (diffDays < 0) {
    className   = 'expired';
    const d     = Math.abs(diffDays);
    statusLabel = `Expired ${d} day${d !== 1 ? 's' : ''} ago`;
  } else if (diffDays === 0) {
    className   = 'red';
    statusLabel = 'Expires today!';
  } else if (diffDays <= 2) {
    className   = 'red';
    statusLabel = `${diffDays} day${diffDays !== 1 ? 's' : ''} left`;
  } else if (diffDays <= 4) {
    className   = 'yellow';
    statusLabel = `${diffDays} days left`;
  } else {
    className   = 'normal';
    statusLabel = `${diffDays} days left`;
  }

  return { className, statusLabel, diffDays };
}

// ── Add Item ─────────────────────────────────────────────────────
function addItem(nameVal, expiryVal, qtyVal, triggerRecipes = true) {
  const itemName   = (nameVal   ?? document.getElementById('item-name').value.trim());
  const expiryDate = (expiryVal ?? document.getElementById('expiry-date').value);
  const quantity   = (qtyVal    ?? document.getElementById('quantity').value);
  const qtyInt     = parseInt(quantity, 10);

  if (!itemName || !expiryDate || !quantity || isNaN(qtyInt) || qtyInt < 1 || !Number.isInteger(Number(quantity))) {
    showToast('Please fill in all fields with valid values.', 'error');
    return;
  }

  const { className, statusLabel } = getExpiryInfo(expiryDate);

  const li           = document.createElement('li');
  li.className       = className;
  li.dataset.name    = itemName;
  li.dataset.expiry  = expiryDate;
  li.dataset.quantity = String(qtyInt);

  // Build inner HTML using escapeHTML to prevent XSS
  const safeItemName = escapeHTML(itemName);
  li.innerHTML = `
    <span class="item-info">
      <span class="item-name-text">${safeItemName}</span>
      <span class="item-meta">Qty: ${escapeHTML(String(qtyInt))} &nbsp;|&nbsp; Expiry: ${escapeHTML(expiryDate)} &nbsp;|&nbsp; ${escapeHTML(statusLabel)}</span>
    </span>
    <button class="delete-btn" onclick="deleteItem(this)" aria-label="Remove ${safeItemName}">&#x2715;</button>
  `;

  document.getElementById('food-items').appendChild(li);

  // Only clear fields and toast when adding from form (not from loadItems)
  if (nameVal === undefined) {
    document.getElementById('item-name').value   = '';
    document.getElementById('expiry-date').value = '';
    document.getElementById('quantity').value    = '';
    document.getElementById('item-name').focus();
    showToast(`"${safeItemName}" added!`, 'success');
  }

  saveItems();
  updateEmptyState();
  updateHeaderStats();

  if (triggerRecipes) generateRecipeSuggestions();
}

// ── Delete Item ──────────────────────────────────────────────────
function deleteItem(btn) {
  const li       = btn.closest('li');
  const itemName = escapeHTML(li.dataset.name);
  li.style.opacity   = '0';
  li.style.transform = 'translateX(30px)';
  setTimeout(() => {
    li.remove();
    saveItems();
    updateEmptyState();
    updateHeaderStats();
    generateRecipeSuggestions();
    showToast(`"${itemName}" removed.`, 'info');
  }, 280);
}

// ── Empty state ──────────────────────────────────────────────────
function updateEmptyState() {
  const list    = document.getElementById('food-items');
  const isEmpty = list.querySelectorAll('li').length === 0;
  let   empty   = list.querySelector('.empty-state');

  if (isEmpty && !empty) {
    empty             = document.createElement('p');
    empty.className   = 'empty-state';
    empty.textContent = 'No items yet. Add something above!';
    list.appendChild(empty);
  } else if (!isEmpty && empty) {
    empty.remove();
  }
}

// ── Header stats ─────────────────────────────────────────────────
function updateHeaderStats() {
  const allItems    = document.querySelectorAll('#food-items li');
  const urgentItems = [...allItems].filter(li =>
    li.classList.contains('red') || li.classList.contains('yellow')
  );

  const statTotal  = document.getElementById('stat-total');
  const statUrgent = document.getElementById('stat-urgent');

  statTotal.querySelector('span').textContent  = allItems.length;
  statUrgent.querySelector('span').textContent = urgentItems.length;
  statUrgent.style.display = urgentItems.length > 0 ? 'block' : 'none';
}

// ── Toast notifications ──────────────────────────────────────────
function showToast(message, type = 'success') {
  const container = document.getElementById('toast-container');
  const toast     = document.createElement('div');
  toast.className = `toast toast-${type}`;
  toast.textContent = message;
  container.appendChild(toast);

  requestAnimationFrame(() => {
    requestAnimationFrame(() => toast.classList.add('show'));
  });

  setTimeout(() => {
    toast.classList.remove('show');
    setTimeout(() => toast.remove(), 350);
  }, 2800);
}

// ── AI Recipe Generation ─────────────────────────────────────────
// Calls the local Node.js proxy at /api/claude (see server.js).
// The proxy forwards the request to Anthropic and injects the API key,
// so no key is ever exposed in browser code.

async function generateRecipeSuggestions() {
  const allItems    = document.querySelectorAll('#food-items li');

  // Only include items expiring within 4 days (red/yellow), NOT expired
  const urgentItems = [...allItems].filter(li =>
    li.classList.contains('red') || li.classList.contains('yellow')
  );

  const output      = document.getElementById('recipe-output');
  const refreshBtn  = document.getElementById('refresh-btn');

  if (urgentItems.length === 0) {
    output.innerHTML = '<p class="empty-state">Add items expiring soon and AI will suggest recipes!</p>';
    return;
  }

  // Build ingredient list with urgency context
  const ingredients = urgentItems.map(li => {
    const { diffDays } = getExpiryInfo(li.dataset.expiry);
    const urgency = diffDays === 0 ? '(expires today)' : `(${diffDays} day${diffDays !== 1 ? 's' : ''} left)`;
    return `${li.dataset.name} ${urgency}`;
  });

  // Show loading state
  output.innerHTML = `
    <div class="recipe-loading">
      <div class="spinner"></div>
      <span>Claude AI is crafting recipes for your expiring items…</span>
    </div>
  `;
  if (refreshBtn) {
    refreshBtn.classList.add('spinning');
    refreshBtn.disabled = true;
  }

  const prompt = `You are a practical home chef assistant. Based on these grocery items expiring soon, suggest 3 recipes that use as many of them as possible. Prioritize items expiring soonest.

Expiring items:
${ingredients.map(i => `- ${i}`).join('\n')}

Respond ONLY with a valid JSON array of exactly 3 recipe objects. No markdown fences, no backticks, no extra text.

Each object must have:
- "name": string (recipe name)
- "uses": string[] (which of the listed ingredients this recipe uses, by name only)
- "time": string (e.g. "25 min")
- "difficulty": "Easy" | "Medium" | "Hard"
- "tip": string (one short practical sentence about using the expiring ingredient)

Example: [{"name":"Tomato Omelette","uses":["tomato","egg"],"time":"15 min","difficulty":"Easy","tip":"Use ripe tomatoes quickly in eggs for a fast breakfast."}]`;

  try {
    const response = await fetch('/api/groq', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt })
    });

    if (!response.ok) {
      const errBody = await response.json().catch(() => ({}));
      throw new Error(errBody?.error?.message || errBody?.error || `Server error: ${response.status}`);
    }

    const data    = await response.json();
    const rawText = data?.choices?.[0]?.message?.content || '';
    const match = rawText.match(/\[[\s\S]*\]/);
if (!match) throw new Error('No valid JSON found in AI response.');
const recipes = JSON.parse(match[0]);

    if (!Array.isArray(recipes) || recipes.length === 0) {
      throw new Error('Unexpected response format from AI.');
    }

    renderRecipes(recipes);

  } catch (err) {
    console.error('Recipe generation failed:', err);
    output.innerHTML = `
      <div class="recipe-error">
        <span>Could not generate recipes: ${escapeHTML(err.message || 'Unknown error')}</span>
        <button onclick="generateRecipeSuggestions()">Try again</button>
      </div>
    `;
  } finally {
    if (refreshBtn) {
      refreshBtn.classList.remove('spinning');
      refreshBtn.disabled = false;
    }
  }
}

// ── Render recipes ───────────────────────────────────────────────
function renderRecipes(recipes) {
  const output = document.getElementById('recipe-output');
  output.innerHTML = '';

  const diffClass = { Easy: 'badge-easy', Medium: 'badge-medium', Hard: 'badge-hard' };

  recipes.forEach((recipe, i) => {
    const li = document.createElement('div');
    li.className = 'recipe-item';
    li.style.animationDelay = `${i * 70}ms`;

    const tags = (recipe.uses || [])
      .map(ing => `<span class="ingredient-tag">${escapeHTML(ing)}</span>`)
      .join('');

    const dc = diffClass[recipe.difficulty] || 'badge-medium';

    li.innerHTML = `
      <div class="recipe-item-header">
        <span class="recipe-item-name">${escapeHTML(recipe.name)}</span>
        <div class="badge-row">
          <span class="badge badge-time">⏱ ${escapeHTML(recipe.time)}</span>
          <span class="badge ${dc}">${escapeHTML(recipe.difficulty)}</span>
        </div>
      </div>
      <div class="recipe-uses">Uses: ${tags}</div>
      <div class="recipe-tip">💡 ${escapeHTML(recipe.tip)}</div>
    `;

    output.appendChild(li);
  });
}

// ── Allow pressing Enter to add item ────────────────────────────
document.addEventListener('keydown', function(e) {
  if (e.key === 'Enter' && ['item-name', 'expiry-date', 'quantity'].includes(e.target.id)) {
    addItem();
  }
});

// ── Init ─────────────────────────────────────────────────────────
document.addEventListener('DOMContentLoaded', function () {
  // Set min date for expiry input to today
  const today = new Date().toISOString().split('T')[0];
  document.getElementById('expiry-date').setAttribute('min', today);

  loadItems();
});