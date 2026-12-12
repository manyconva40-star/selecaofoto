export type DeliveryUrgency =
  | 'delivered'
  | 'overdue'
  | 'today'
  | 'critical'
  | 'warning'
  | 'normal';

export interface DeliveryDeadlineInfo {
  deadlineDays: number;
  dueDate: Date;
  formattedDueDate: string;
  daysRemaining: number;
  urgency: DeliveryUrgency;
  isCustomRush: boolean;
}

/**
 * Converte uma data YYYY-MM-DD (ou ISO) somando N dias no calendário local sem deslocamento de fuso.
 */
export function addDaysToDateString(dateStr: string, days: number): Date | null {
  const datePart = dateStr.slice(0, 10);
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(datePart);
  if (!match) return null;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const result = new Date(year, month - 1, day + days);
  return Number.isNaN(result.getTime()) ? null : result;
}

/**
 * Calcula data limite, dias restantes e nível de urgência para exibição no dashboard.
 */
export function getDeliveryDeadlineInfo(
  sessionDate?: string | null,
  createdAt?: string | null,
  deadlineDaysInput?: number | null,
  isDelivered?: boolean
): DeliveryDeadlineInfo | null {
  const deadlineDays =
    typeof deadlineDaysInput === 'number' && Number.isFinite(deadlineDaysInput) && deadlineDaysInput >= 1
      ? Math.round(deadlineDaysInput)
      : 30;

  const baseDate = sessionDate || createdAt;
  if (!baseDate) return null;

  const dueDate = addDaysToDateString(baseDate, deadlineDays);
  if (!dueDate) return null;

  const now = new Date();
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const dueStart = new Date(dueDate.getFullYear(), dueDate.getMonth(), dueDate.getDate());
  const daysRemaining = Math.round(
    (dueStart.getTime() - todayStart.getTime()) / (1000 * 60 * 60 * 24)
  );

  let urgency: DeliveryUrgency = 'normal';
  if (isDelivered) {
    urgency = 'delivered';
  } else if (daysRemaining < 0) {
    urgency = 'overdue';
  } else if (daysRemaining === 0) {
    urgency = 'today';
  } else if (daysRemaining <= 3) {
    urgency = 'critical';
  } else if (daysRemaining <= 7) {
    urgency = 'warning';
  }

  return {
    deadlineDays,
    dueDate,
    formattedDueDate: dueDate.toLocaleDateString('pt-BR'),
    daysRemaining,
    urgency,
    isCustomRush: deadlineDays < 30,
  };
}

export function formatDeadlineCountdown(daysRemaining: number): string {
  if (daysRemaining < 0) {
    const overdueDays = Math.abs(daysRemaining);
    return overdueDays === 1 ? 'Atrasado há 1 dia' : `Atrasado há ${overdueDays} dias`;
  }
  if (daysRemaining === 0) return 'Vence hoje!';
  if (daysRemaining === 1) return 'Falta 1 dia';
  return `Faltam ${daysRemaining} dias`;
}
