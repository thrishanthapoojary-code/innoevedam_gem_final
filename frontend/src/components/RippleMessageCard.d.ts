import type { FC } from "react";

export interface RippleMessageCardProps {
  node: {
    nodeId?: string;
    decisionId?: string;
    targetTeamId: string;
    orderHop: 1 | 2 | number;
    consequence: string;
    actionItem: string;
    reversalStep: string;
    visibility: "need_to_know" | "org_wide" | string;
    status?: "pending" | "active" | "completed" | "reversed" | string;
    ownerName?: string;
    dueDate?: string;
    acknowledged?: boolean;
    blocked?: boolean;
    blockerReason?: string;
    isRedacted?: boolean;
    completionPct?: number;
    decisionTitle?: string;
    tasks?: Array<{ id: string; label: string; done: boolean }>;
    createdAt?: string;
    updatedAt?: string;
  };
  teamName?: string;
  decisionTitle?: string;
  decisionId?: string;
  forceReversed?: boolean;
  busy?: boolean;
  previewMode?: boolean;
  onAcknowledge?: (nodeId: string) => void;
  onComplete?: (nodeId: string) => void;
  onToggleTask?: (nodeId: string, taskId: string) => void;
}

declare const RippleMessageCard: FC<RippleMessageCardProps>;
export default RippleMessageCard;
