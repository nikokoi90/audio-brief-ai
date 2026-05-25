export type SummaryStyle = "short" | "protocol" | "tasks";
export type OutputMode = "summary" | "longread";

export type ProcessResponse = {
  fileName: string;
  uploadedFiles: string[];
  transcript: string;
  summary: string;
  language: string;
  meetingType: string;
  summaryStyle: SummaryStyle;
  outputMode: OutputMode;
  chunkCount: number;
  normalizedFormat: string;
  createdAt: string;
};

export type ApiError = {
  error: string;
};

export type UserRole = "admin" | "user";

export type PublicUser = {
  id: string;
  username: string;
  role: UserRole;
  active: boolean;
  createdAt: string;
};
