// api.ts
// The single response envelope and the closed set of error codes. Every later
// task that needs a new code adds it to ErrorCode here so web and api stay in step.

export type ErrorCode =
  | 'VALIDATION_ERROR'
  | 'UNAUTHORIZED'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'CONFLICT'
  | 'RATE_LIMITED'
  | 'INTERNAL_ERROR'
  | 'PAYLOAD_TOO_LARGE'
  | 'UNSUPPORTED_MEDIA_TYPE'
  | 'BAD_REQUEST'
  | 'OTP_INVALID'
  | 'OTP_EXPIRED'
  | 'OTP_LOCKED'
  | 'OTP_COOLDOWN'
  | 'OTP_DELIVERY_UNCONFIGURED'
  | 'OTP_DELIVERY_FAILED'
  | 'ACCOUNT_LOCKED'
  | 'RESET_LINK_INVALID'
  | 'EXAM_NOT_OPEN'
  | 'EXAM_WINDOW_CLOSED'
  | 'LOCATION_REQUIRED'
  | 'MOBILE_REQUIRED'
  | 'ALREADY_ATTEMPTED'
  | 'EXAM_PAUSED'
  | 'NOT_PAUSED'
  | 'ANOTHER_EXAM_IN_PROGRESS'
  | 'EMAIL_NOT_CONFIGURED'
  | 'AI_NOT_CONFIGURED'
  | 'EXAM_NOT_OVER'
  | 'ATTEMPT_LOCKED'
  | 'SESSION_SUPERSEDED'
  | 'QUESTIONS_LOCKED'
  | 'EVALUATION_LOCKED'
  | 'MARKS_OUT_OF_RANGE'
  | 'MCQ_NOT_MARKABLE'
  | 'ROLE_CHANGE_FORBIDDEN'
  | 'COLLEGE_INACTIVE'
  | 'NEXT_ROUND_MISSING'
  | 'NEXT_DRIVE_MISSING'
  | 'TARGET_HAS_QUESTIONS'
  | 'MIXED_DRIVES'
  | 'SAME_ROUND_BATCH'
  | 'BAD_GATEWAY'
  | 'STORAGE_NOT_CONFIGURED'
  | 'PROJECT_UNREADABLE'
  | 'SUBMISSION_CLOSED'
  | 'INVALID_FILE_TYPE'
  | 'UPLOADS_BUSY'
  | 'NOT_SUBMITTED'
  | 'FEEDBACK_EXISTS';

export interface ApiSuccess<T> {
  success: true;
  data: T;
}

export interface ApiFailure {
  success: false;
  error: { message: string; code: ErrorCode; details?: unknown };
}

export type ApiResponse<T> = ApiSuccess<T> | ApiFailure;
