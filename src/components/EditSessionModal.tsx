'use client';

import { useState, useEffect } from 'react';
import { X, Loader2, CalendarClock, AlertCircle } from 'lucide-react';
import {
  addDaysToDateString,
  diffDaysBetweenDateStrings,
  formatDateToInputValue,
} from '@/utils/deliveryDeadline';

export interface EditableSession {
  id: string;
  client_name: string;
  session_date?: string | null;
  created_at?: string | null;
  max_selections?: number | null;
  delivery_deadline_days?: number | null;
  password?: string | null;
}

interface EditSessionModalProps {
  session: EditableSession;
  onClose: () => void;
  onSaved: (updatedSession: EditableSession) => void;
}

export default function EditSessionModal({
  session,
  onClose,
  onSaved,
}: EditSessionModalProps) {
  const initialSessionDate = session.session_date
    ? session.session_date.slice(0, 10)
    : '';
  const initialBaseDate =
    initialSessionDate ||
    (session.created_at ? session.created_at.slice(0, 10) : formatDateToInputValue(new Date()));
  const initialDeadlineDays =
    typeof session.delivery_deadline_days === 'number' &&
    Number.isFinite(session.delivery_deadline_days) &&
    session.delivery_deadline_days >= 1
      ? Math.round(session.delivery_deadline_days)
      : 30;
  const initialDeliveryDateObj = addDaysToDateString(initialBaseDate, initialDeadlineDays);

  const [clientName, setClientName] = useState(session.client_name || '');
  const [sessionDate, setSessionDate] = useState(initialSessionDate);
  const [maxSelections, setMaxSelections] = useState(
    session.max_selections !== null && session.max_selections !== undefined
      ? String(session.max_selections)
      : '0'
  );
  const [deadlineDays, setDeadlineDays] = useState(String(initialDeadlineDays));
  const [deliveryDate, setDeliveryDate] = useState(
    initialDeliveryDateObj ? formatDateToInputValue(initialDeliveryDateObj) : ''
  );
  const [password, setPassword] = useState(session.password || '');
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const getEffectiveBaseDate = (dateOverride?: string) => {
    const candidate = dateOverride !== undefined ? dateOverride : sessionDate;
    return (
      candidate ||
      (session.created_at ? session.created_at.slice(0, 10) : formatDateToInputValue(new Date()))
    );
  };

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isSaving) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isSaving, onClose]);

  const handleSessionDateChange = (nextDate: string) => {
    setSessionDate(nextDate);
    setError(null);

    const parsedDays = parseInt(deadlineDays, 10);
    if (Number.isFinite(parsedDays) && parsedDays >= 1) {
      const base = getEffectiveBaseDate(nextDate);
      const nextDue = addDaysToDateString(base, parsedDays);
      if (nextDue) {
        setDeliveryDate(formatDateToInputValue(nextDue));
      }
    }
  };

  const handleDeadlineDaysChange = (value: string) => {
    setDeadlineDays(value);
    setError(null);

    const parsedDays = parseInt(value, 10);
    if (Number.isFinite(parsedDays) && parsedDays >= 1) {
      const nextDue = addDaysToDateString(getEffectiveBaseDate(), parsedDays);
      if (nextDue) {
        setDeliveryDate(formatDateToInputValue(nextDue));
      }
    }
  };

  const handleDeliveryDateChange = (nextDeliveryDate: string) => {
    setDeliveryDate(nextDeliveryDate);
    setError(null);

    if (!nextDeliveryDate) return;
    const diff = diffDaysBetweenDateStrings(getEffectiveBaseDate(), nextDeliveryDate);
    if (diff !== null) {
      setDeadlineDays(String(diff));
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const trimmedName = clientName.trim();
    if (!trimmedName) {
      setError('Informe o nome da cliente.');
      return;
    }

    const parsedMax = parseInt(maxSelections, 10);
    if (!Number.isFinite(parsedMax) || parsedMax < 0) {
      setError('Informe uma quantidade válida de fotos do pacote (0 ou maior).');
      return;
    }

    const parsedDays = parseInt(deadlineDays, 10);
    if (!Number.isFinite(parsedDays) || parsedDays < 1) {
      setError('A data de entrega deve ser de pelo menos 1 dia após a data do ensaio.');
      return;
    }

    setIsSaving(true);
    try {
      const response = await fetch(`/api/sessions/${session.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          client_name: trimmedName,
          session_date: sessionDate || null,
          max_selections: parsedMax,
          delivery_deadline_days: parsedDays,
          password: password.trim() === '' ? null : password.trim(),
        }),
      });

      const data = await response.json();

      if (!response.ok) {
        setError(data?.error || 'Não foi possível salvar as alterações da sessão.');
        return;
      }

      onSaved(data.session);
      onClose();
    } catch (err) {
      console.error('Erro ao editar sessão:', err);
      setError('Erro de conexão ao salvar as alterações.');
    } finally {
      setIsSaving(false);
    }
  };

  const parsedDaysNumber = parseInt(deadlineDays, 10);
  const deliveryPreview =
    deliveryDate && /^\d{4}-\d{2}-\d{2}$/.test(deliveryDate)
      ? addDaysToDateString(deliveryDate, 0)?.toLocaleDateString('pt-BR')
      : null;

  return (
    <div
      className="fixed inset-0 bg-black/75 z-50 flex items-center justify-center p-4"
      onClick={() => !isSaving && onClose()}
    >
      <div
        className="bg-dark-card border border-dark-border p-6 sm:p-8 rounded-2xl max-w-lg w-full shadow-2xl relative overflow-y-auto max-h-[92vh]"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={onClose}
          disabled={isSaving}
          aria-label="Fechar modal de edição"
          className="absolute top-5 right-5 p-1.5 rounded-lg text-text-muted hover:text-white hover:bg-zinc-800 transition-colors cursor-pointer disabled:opacity-50"
        >
          <X className="w-5 h-5" />
        </button>

        <div className="mb-6 pr-8">
          <h3 className="font-serif text-2xl font-semibold text-white tracking-tight">
            Editar Sessão
          </h3>
          <p className="text-text-muted text-xs sm:text-sm font-light mt-1">
            Atualize os dados do ensaio, pacote ou data de entrega.
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-text-muted mb-1.5">
              Nome da Cliente
            </label>
            <input
              type="text"
              required
              value={clientName}
              onChange={(e) => setClientName(e.target.value)}
              disabled={isSaving}
              className="w-full bg-zinc-900 border border-dark-border rounded-lg px-4 py-2.5 text-sm text-white focus:outline-none focus:border-gold-premium transition-colors"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-text-muted mb-1.5">
                Data do Ensaio
              </label>
              <input
                type="date"
                value={sessionDate}
                onChange={(e) => handleSessionDateChange(e.target.value)}
                disabled={isSaving}
                className="w-full bg-zinc-900 border border-dark-border rounded-lg px-4 py-2.5 text-sm text-white focus:outline-none focus:border-gold-premium transition-colors"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-text-muted mb-1.5">
                Fotos do Pacote
              </label>
              <input
                type="number"
                min="0"
                required
                value={maxSelections}
                onChange={(e) => setMaxSelections(e.target.value)}
                disabled={isSaving}
                className="w-full bg-zinc-900 border border-dark-border rounded-lg px-4 py-2.5 text-sm text-white focus:outline-none focus:border-gold-premium transition-colors"
              />
            </div>
          </div>

          {/* Data de Entrega e Prazo */}
          <div className="p-4 rounded-xl bg-zinc-900/50 border border-dark-border/80 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-text-muted">
                <CalendarClock className="w-3.5 h-3.5 text-gold-premium" />
                <span>Data de Entrega</span>
              </span>
              {deliveryPreview && Number.isFinite(parsedDaysNumber) && parsedDaysNumber >= 1 && (
                <span className="text-xs text-gold-premium font-medium">
                  {deliveryPreview} ({parsedDaysNumber}d)
                </span>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] text-text-muted mb-1">
                  Escolher data
                </label>
                <input
                  type="date"
                  value={deliveryDate}
                  onChange={(e) => handleDeliveryDateChange(e.target.value)}
                  disabled={isSaving}
                  className="w-full bg-zinc-900 border border-dark-border rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-gold-premium transition-colors"
                />
              </div>

              <div>
                <label className="block text-[11px] text-text-muted mb-1">
                  Prazo em dias
                </label>
                <div className="relative">
                  <input
                    type="number"
                    min="1"
                    required
                    value={deadlineDays}
                    onChange={(e) => handleDeadlineDaysChange(e.target.value)}
                    disabled={isSaving}
                    className="w-full bg-zinc-900 border border-dark-border rounded-lg px-3 py-2 pr-11 text-sm text-white focus:outline-none focus:border-gold-premium transition-colors"
                  />
                  <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-text-muted pointer-events-none">
                    dias
                  </span>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
              {[
                { label: 'Urgente (3d)', value: '3' },
                { label: '7 dias', value: '7' },
                { label: '15 dias', value: '15' },
                { label: 'Padrão (30d)', value: '30' },
              ].map((preset) => {
                const isActive = deadlineDays === preset.value;
                return (
                  <button
                    key={preset.value}
                    type="button"
                    disabled={isSaving}
                    onClick={() => handleDeadlineDaysChange(preset.value)}
                    className={`px-2.5 py-1 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
                      isActive
                        ? 'bg-gold-premium/15 border-gold-premium/50 text-gold-premium'
                        : 'bg-zinc-900 border-dark-border text-text-muted hover:text-white hover:border-zinc-700'
                    }`}
                  >
                    {preset.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-text-muted mb-1.5">
              Senha de Acesso (Opcional)
            </label>
            <input
              type="text"
              placeholder="Deixe em branco para acesso sem senha"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              disabled={isSaving}
              className="w-full bg-zinc-900 border border-dark-border rounded-lg px-4 py-2.5 text-sm text-white focus:outline-none focus:border-gold-premium transition-colors"
            />
          </div>

          {error && (
            <div className="flex items-start gap-2 p-3 rounded-lg bg-red-500/10 border border-red-500/25 text-red-300 text-xs leading-relaxed">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          <div className="flex gap-3 pt-2">
            <button
              type="button"
              onClick={onClose}
              disabled={isSaving}
              className="flex-1 border border-dark-border bg-zinc-900/50 hover:bg-zinc-800 text-text-muted hover:text-white font-medium py-3 rounded-lg text-sm transition-all cursor-pointer disabled:opacity-50"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={isSaving}
              className="flex-1 bg-gold-premium hover:bg-gold-premium-hover text-zinc-950 font-semibold py-3 rounded-lg text-sm transition-all cursor-pointer disabled:opacity-60 flex items-center justify-center gap-2"
            >
              {isSaving ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Salvando...</span>
                </>
              ) : (
                <span>Salvar Alterações</span>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
