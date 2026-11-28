export type UserRole = "admin" | "manager" | "member";
export type DecisionStatus = "draft" | "approved" | "reversed";
export type RippleVisibility = "need_to_know" | "org_wide";
export type RippleStatus = "pending" | "active" | "completed" | "reversed";

export interface UserProfile {
  uid: string;
  email: string;
  role: UserRole;
  teamId: string;
  createdAt: string;
  updatedAt: string;
}

export interface Team {
  teamId: string;
  name: string;
  dependencies: string[];
  confidentialFields: string[];
}

export interface Decision {
  decisionId: string;
  title: string;
  summary: string;
  status: DecisionStatus;
  ownerId: string;
  ownerTeamId: string;
  isConfidential: boolean;
  createdAt: string;
  updatedAt: string;
  approvedAt: string | null;
  reversedAt: string | null;
}

export interface RippleNode {
  nodeId: string;
  decisionId: string;
  targetTeamId: string;
  orderHop: 1 | 2;
  consequence: string;
  actionItem: string;
  visibility: RippleVisibility;
  reversalStep: string;
  status: RippleStatus;
  createdAt: string;
  updatedAt: string;
}
