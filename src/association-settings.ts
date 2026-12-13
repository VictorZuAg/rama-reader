import { invoke } from '@tauri-apps/api/core';

type Format = 'markdown' | 'json' | 'yaml';
interface FormatStatus {
  format: Format;
  isDefault: boolean;
  available: boolean;
}

const names: Record<Format, [string, string]> = {
  markdown: ['Markdown', '.md, .markdown'],
  json: ['JSON', '.json'],
  yaml: ['YAML', '.yaml, .yml'],
};

export function initAssociationSettings() {
  const dialog = document.querySelector<HTMLDialogElement>('#default-prompt')!;
  const opener = document.querySelector<HTMLButtonElement>('#default-open')!;
  const formats = document.querySelector<HTMLFieldSetElement>('#default-formats')!;
  const options = document.querySelector('#default-options')!;
  const accept = document.querySelector<HTMLButtonElement>('#default-accept')!;
  const later = document.querySelector<HTMLButtonElement>('#default-later')!;
  const feedback = document.querySelector('#default-feedback')!;
  const pending = new Set<Format>();
  const preference = 'reader-default-format-setup';
  let statuses: FormatStatus[] = [];
  let busy = false;
  let seen = false;
  let settingsOpened = false;
  let sequence = 0;

  try { seen = localStorage.getItem(preference) === '1'; } catch { /* use session preference */ }

  function remember() {
    seen = true;
    try { localStorage.setItem(preference, '1'); } catch { /* use session preference */ }
  }

  function loadOptions() {
    const active = dialog.open ? document.activeElement : null;
    const restore = active instanceof HTMLInputElement && options.contains(active) ? active.value : undefined;
    options.replaceChildren();
    for (const status of statuses) {
      const [title, extensions] = names[status.format];
      if (!status.available || status.isDefault) pending.delete(status.format);
      const row = document.createElement('label');
      row.className = 'association-option';
      const checkbox = document.createElement('input');
      checkbox.type = 'checkbox';
      checkbox.value = status.format;
      checkbox.checked = status.isDefault || pending.has(status.format);
      checkbox.disabled = status.isDefault || !status.available;
      const details = document.createElement('span');
      details.className = 'association-option-label';
      const name = document.createElement('strong');
      name.textContent = title;
      const suffix = document.createElement('span');
      suffix.textContent = extensions;
      details.append(name, suffix);
      const state = document.createElement('span');
      state.className = 'association-status';
      state.textContent = status.isDefault ? 'Ya es predeterminado' : !status.available ? 'No disponible' : '';
      row.append(checkbox, details, state);
      options.append(row);
      checkbox.addEventListener('change', () => {
        if (checkbox.checked) pending.add(status.format);
        else pending.delete(status.format);
        accept.disabled = pending.size === 0;
      });
      if (restore === status.format && !checkbox.disabled) checkbox.focus();
    }
    accept.disabled = busy || pending.size === 0;
  }

  function showSettings(manual: boolean) {
    if (dialog.open) return;
    settingsOpened = manual;
    feedback.textContent = statuses.some(status => status.isDefault)
      ? 'Para elegir otra app para un formato ya asociado, usa Abrir con en Finder.' : '';
    later.textContent = manual ? 'Cerrar' : 'Ahora no';
    loadOptions();
    dialog.showModal();
  }

  async function refresh(auto = false) {
    const request = ++sequence;
    try {
      const result = await invoke<FormatStatus[] | null>('default_reader_status');
      if (request !== sequence) return;
      opener.hidden = result === null;
      statuses = result ?? [];
      if (dialog.open) loadOptions();
      if (auto && !seen && statuses.some(status => status.available && !status.isDefault)) showSettings(false);
    } catch {
      if (dialog.open) feedback.textContent = 'No se pudieron consultar los formatos en macOS.';
    }
  }

  opener.addEventListener('click', () => { showSettings(true); void refresh(); });
  later.addEventListener('click', () => dialog.close());
  dialog.addEventListener('cancel', event => { if (busy) event.preventDefault(); });
  dialog.addEventListener('close', () => {
    if (!settingsOpened) remember();
    pending.clear();
    if (settingsOpened) opener.focus();
  });

  accept.addEventListener('click', async () => {
    if (busy || !pending.size) return;
    busy = true;
    formats.disabled = true;
    later.disabled = true;
    accept.disabled = true;
    feedback.textContent = 'Esperando a macOS…';
    let applied = false;
    try {
      await invoke('set_default_reader', { formats: [...pending] });
      applied = true;
    } catch (error) {
      feedback.textContent = typeof error === 'string' ? error : 'No se pudo aplicar la selección.';
    } finally {
      formats.disabled = false;
      later.disabled = false;
      busy = false;
      await refresh();
    }
    if (applied) feedback.textContent = pending.size
      ? 'macOS aún no confirma todos los formatos elegidos.' : 'Selección aplicada.';
  });
  window.addEventListener('focus', () => { if (!busy) void refresh(true); });
  void refresh(true);
}
