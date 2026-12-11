export type MarkStatus = "confirmed" | "pending" | "rejected";

const LABEL: Record<MarkStatus, string> = {
  confirmed: "Подтверждено",
  pending: "На проверке",
  rejected: "Не соответствует",
};

const FILL: Record<MarkStatus, string> = {
  confirmed: "#15803D",
  pending: "#E0A800",
  rejected: "#DC2626",
};

export function markStatus(
  status: "DRAFT" | "PENDING" | "CONFIRMED" | "REJECTED" | "UNVERIFIED" | "VERIFIED" | null | undefined,
): MarkStatus | null {
  if (status === "CONFIRMED" || status === "VERIFIED") {
    return "confirmed";
  }
  if (status === "PENDING") {
    return "pending";
  }
  if (status === "REJECTED") {
    return "rejected";
  }
  return null;
}

export default function VerificationMark({ status }: { status: MarkStatus }) {
  const label = LABEL[status];
  return (
    <span title={label} aria-label={label} className="inline-flex h-4 w-4 shrink-0">
      <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
        <rect width="16" height="16" rx="4" fill={FILL[status]} />
        {status === "confirmed" ? (
          <path
            d="M4.2 8.2 6.7 10.6 11.8 5.4"
            fill="none"
            stroke="#fff"
            strokeWidth="1.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        ) : null}
        {status === "pending" ? (
          <path d="M4.2 8h7.6" fill="none" stroke="#fff" strokeWidth="1.6" strokeLinecap="round" />
        ) : null}
        {status === "rejected" ? (
          <path
            d="M5.1 5.1 10.9 10.9M10.9 5.1 5.1 10.9"
            fill="none"
            stroke="#fff"
            strokeWidth="1.6"
            strokeLinecap="round"
          />
        ) : null}
      </svg>
    </span>
  );
}
