// AI/MCP proposal kartı. Sohbet ve grafik aynı accessible kart modelini kullanır.
import { el } from './ui-helpers.js';
import { approvalRequiredPayload, proposalStatusPayload } from '../../shared/approval-contract.js';

export const ACTION_STATUS_LABELS = Object.freeze({
  draft: 'TASLAK', awaiting_approval: 'ONAY BEKLİYOR', approved: 'ONAYLANDI',
  applying: 'UYGULANIYOR', applied: 'TAMAMLANDI', rejected: 'REDDEDİLDİ',
  cancelled: 'İPTAL EDİLDİ', expired: 'SÜRESİ DOLDU', rolled_back: 'GERİ ALINDI',
});

export function actionCardModel(proposal, result = null) {
  if (!proposal) return null;
  const status = result?.status ?? proposal.status;
  const partial = result?.partial === true || result?.result?.partial === true;
  return {
    proposalId: proposal.id,
    commandId: proposal.commandId ?? null,
    status,
    statusLabel: partial && status === 'applied' ? 'KISMI UYGULAMA' : (ACTION_STATUS_LABELS[status] ?? String(status).toUpperCase()),
    partial,
    scopeKey: proposal.scopeKey,
    operationCount: proposal.operations?.length ?? 0,
    mutatingCount: proposal.classification?.mutatingCount ?? proposal.operations?.length ?? 0,
    expiresAt: new Date(proposal.expiresAt).toISOString(),
    mutationApplied: status === 'applied' && proposal.mutationApplied === true,
    canApprove: ['draft', 'awaiting_approval'].includes(status),
    canReject: ['draft', 'awaiting_approval', 'approved'].includes(status),
    summary: result?.summary ?? `${proposal.operations?.length ?? 0} işlem · ${proposal.scopeKey}`,
    ...(result ? { result } : {}),
  };
}

/**
 * DOM yalnızca bu fonksiyonda kullanılır; saf model testleri Node'da çalışabilir.
 * Onay hash'i karttan alınamaz; servis proposal'ın kendi approvalHash'ini kullanır.
 */
export function renderActionCard(proposal, {
  result = null, onApprove = null, onReject = null, onPreview = null, onCancel = null,
} = {}) {
  const model = actionCardModel(proposal, result);
  if (!model) return null;
  const card = el('section', {
    className: `action-card action-card-${model.status}`,
    ariaLabel: `AI işlemi: ${model.statusLabel}`,
  });
  card.dataset.proposalId = model.proposalId;
  card.dataset.status = model.status;
  if (model.partial) card.dataset.partial = 'true';
  const actions = [];
  if (onPreview) {
    actions.push(el('button', { type: 'button', className: 'btn sm', textContent: 'Önizlemeyi göster', onclick: () => onPreview(proposal) }));
  }
  if (model.canReject) {
    actions.push(el('button', {
      type: 'button', className: 'btn sm danger', textContent: 'Vazgeç',
      onclick: () => onReject?.(proposal),
    }));
  }
  if (model.canApprove && onApprove) {
    actions.push(el('button', {
      type: 'button', className: 'btn main sm', textContent: 'Animasyonla uygula',
      onclick: () => onApprove(proposal),
    }));
  }
  if (model.canReject && onCancel) {
    actions.push(el('button', { type: 'button', className: 'btn sm', textContent: 'İptal', onclick: () => onCancel(proposal) }));
  }
  const children = [
    el('div', { className: 'action-card-kicker', textContent: `✦ ÖNERİ · ${model.proposalId}` }),
    el('strong', { textContent: `${model.statusLabel} · ${model.scopeKey}` }),
    el('p', { className: 'note', textContent: model.summary }),
    el('small', { textContent: `${model.operationCount} işlem · ${model.mutatingCount} kalıcı değişiklik${model.partial ? ' · kısmi · doğrulama eksik' : (model.mutationApplied ? ' · uygulandı' : ' · henüz uygulanmadı')}` }),
  ];
  if (actions.length) children.push(el('div', { className: 'acts' }, ...actions));
  card.append(...children);
  return card;
}

export function approvalCardPayload(proposal) {
  return approvalRequiredPayload(proposal);
}

export function proposalCardPayload(proposal, result = null) {
  return proposalStatusPayload(proposal, result);
}
