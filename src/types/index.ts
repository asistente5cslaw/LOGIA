export type RoleCategory = 'dignatario' | 'oficial' | 'general';

export type MasonicDegree = 'aprendiz' | 'companero' | 'maestro';

export type MemberStatusCondition = 'activo' | 'ad_vitam' | 'dual' | 'inactivo';

export type InstitutionalRoleCode =
  | 'adm'  // Administrador del sistema
  | 'vm'   // Venerable
  | 'sec'  // Secretario
  | 'tes'  // Tesorero
  | 'vig'  // Vigilantes
  | 'pm'   // Past Master
  | 'mae'  // Maestro
  | 'comp' // Compañero
  | 'apr'  // Aprendiz
  | 'her'  // Hermano (alias)
  | 'pv'   // Primer Vigilante (alias)
  | 'sv'   // Segundo Vigilante (alias)
  | 'vmi'  // VMI (alias)
  | 'ora'  // Orador (alias)
  | 'mc'   // Maestro de Ceremonia (alias)
  | 'pe'
  | 'se'
  | 'pd'
  | 'sd'
  | 'gt'
  | 'hos'
  | 'arm';

export type TechnicalRole = 'admin' | 'secretary' | 'dignitary' | 'treasurer' | 'member';

export type Permission =
  | 'view'
  | 'create'
  | 'edit'
  | 'approve'
  | 'archive'
  | 'manage_users'
  | 'manage_members'
  | 'manage_events'
  | 'manage_minutes'
  | 'manage_attendance'
  | 'view_sensitive_info'
  | 'export_data'
  | 'configure_lodge';

export interface Role {
  id: InstitutionalRoleCode;
  name: string;
  category: RoleCategory;
  order: number;
  technicalRole: TechnicalRole;
  defaultPermissions: Permission[];
}

export interface Member {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
  hasUserAccount?: boolean;
  personType?: 'miembro' | 'visitante';
  roleId: InstitutionalRoleCode;
  phone?: string;
  avatarUrl?: string;
  degree: MasonicDegree | null;
  condition: MemberStatusCondition;
  motherLodge?: string;
  initiationDate?: string;
  passingDate?: string;
  raisingDate?: string;
  diplomaNumber?: string;
  passportNumber?: string;
  otherBodies?: string[];
  joinedAt: string;
  isActive: boolean;
  deletedAt?: string;
  createdAt?: string;
  updatedAt?: string;
  attendancePeriodId?: string;
  // Estado de revisión de identidad; los campos selfie se conservan por compatibilidad histórica.
  identityVerified?: boolean;
  identityStatus?: 'pending' | 'verified' | 'rejected' | 'not_started';
  selfieUrl?: string;
  identityValidatedAt?: string;
  identityValidatedBy?: string;
  identityNotes?: string;
}

export interface MemberLinkRequest {
  id: string;
  sourceMemberId: string;
  candidateMemberId: string;
  sourceEmail: string;
  sourceDisplayName: string;
  candidateName: string;
  createdAt: string;
}

export interface UserProfile {
  id: string;
  email: string;
  memberId?: string;
  displayName: string;
  roleId: InstitutionalRoleCode;
  technicalRole: TechnicalRole;
  identityVerified: boolean;
  identityStatus: 'pending' | 'verified' | 'rejected' | 'not_started';
  accessDisabled?: boolean;
  createdAt: string;
}

export interface User {
  id: string;
  email: string;
  memberId?: string;
  displayName: string;
  isAuthenticated: boolean;
  profile?: UserProfile;
}

export type MasonicBodyId =
  | 'uf21'
  | 'glp'
  | 'interlogias'
  | 'york'
  | 'supremo_consejo'
  | 'shriners';

export interface MasonicBody {
  id: MasonicBodyId;
  name: string;
  shortName: string;
  symbol: string;
  appleEmoji: string;
  color: string;
  description?: string;
}

export type EventStatus = 'programada' | 'convocada' | 'celebrada' | 'cancelada';
export type EventCategory = 'tenida' | 'reunion_masonica' | 'reunion_fraternal' | 'otro';

export interface EventDegreeSegment {
  id: string;
  eventId: string;
  degree: MasonicDegree;
  sequence: number;
  startTime?: string;
  endTime?: string;
  createdAt: string;
}

export interface LodgeEvent {
  id: string;
  title: string;
  bodyId: MasonicBodyId;
  degreeRequired: MasonicDegree;
  roleRequired?: InstitutionalRoleCode;
  startDate: string; // ISO string or YYYY-MM-DD
  endDate?: string; // Optional end date for multi-day
  startTime?: string; // HH:mm
  endTime?: string; // HH:mm
  isAllDay: boolean;
  /** Categoría canónica de la actividad; determina su comportamiento. */
  eventCategory: EventCategory;
  location: string;
  notes?: string;
  convocationText?: string;
  convocationPdfUrl?: string;
  convocationPdfFileName?: string;
  convocationPdfFileSize?: number;
  convocationPdfs?: ConvocationPdf[];
  googleCalendarEventId?: string;
  googleCalendarHtmlLink?: string;
  googleCalendarSyncStatus?: 'not_connected' | 'synced' | 'pending' | 'error';
  googleCalendarSyncError?: string;
  googleCalendarSyncedAt?: string;
  status: EventStatus;
  createdBy: string;
  createdByName?: string;
  createdAt: string;
  updatedAt?: string;
  conflictJustification?: string;
  conflictApprovedBy?: string;
  conflictApprovedAt?: string;
  degreeSegments?: EventDegreeSegment[];
}

export interface ConvocationPdf {
  id: string;
  eventId: string;
  path: string;
  fileName: string;
  fileSize?: number;
  createdAt: string;
}

export interface EventConflict {
  id: string;
  eventId1: string;
  eventId2: string;
  reason: string;
  resolved: boolean;
  resolvedBy?: string;
  resolvedAt?: string;
  justification?: string;
  createdAt: string;
}

export type MinuteStatus = 'borrador' | 'circulada' | 'aprobada';

export type MinuteDocumentType = 'tenida' | 'duelo' | 'suspension' | 'administrativa';

export type MinuteVisibilityMode = 'degree' | 'roles';

export interface MinuteCorrection {
  id: string;
  minuteId: string;
  authorId: string;
  authorName: string;
  comment: string;
  createdAt: string;
  editedAt?: string;
  deletedAt?: string;
}

export interface Minute {
  id: string;
  number: number; // Consecutivo anual
  year: number;
  formatNumber: string; // Código manual: 12, 12-1, 12-2, etc.
  documentType?: MinuteDocumentType;
  title: string;
  description: string;
  meetingDate: string;
  degree: MasonicDegree;
  visibilityMode?: MinuteVisibilityMode;
  allowedRoleIds?: InstitutionalRoleCode[]; // Roles autorizados cuando visibilityMode es roles
  status: MinuteStatus;
  approvalEventId?: string;
  approvalEventTitle?: string;
  approvalEventDate?: string;
  eventId?: string; // ID de la tenida / convocatoria asociada
  eventTitle?: string; // Título de la tenida asociada
  segmentId?: string; // Tramo de grado de la tenida asociada
  volume?: string; // Tomo
  folio?: string; // Folio
  notes?: string;
  pdfUrl?: string;
  pdfFileName?: string;
  pdfFileSize?: number;
  corrections?: MinuteCorrection[];
  readBy?: string[]; // IDs de miembros que leyeron
  allowedMemberIds?: string[]; // Permisos de acceso individual
  createdBy: string;
  createdByName?: string;
  createdAt: string;
  updatedAt: string;
}

export type AttendanceStatus = 'presente' | 'excusa' | 'ausente';

export type AttendanceResponseStatus = 'confirmada' | 'excusa';

export interface AttendanceResponse {
  id: string;
  eventId: string;
  segmentId: string;
  memberId: string;
  status: AttendanceResponseStatus;
  excuseReason?: string;
  submittedAt: string;
  updatedAt: string;
}

export interface AttendanceRecord {
  id: string;
  eventId: string;
  segmentId?: string;
  memberId: string;
  status: AttendanceStatus;
  updatedBy: string;
  updatedAt: string;
  excuseReason?: string;
  excuseSubmittedAt?: string;
}

export interface AttendancePercentage {
  percentage: number;
  recordedMeetings: number;
}

export interface MemberPendingBalance {
  id: string;
  memberId: string;
  amount: number;
  currency: 'PAB' | 'USD';
  notes?: string;
  updatedBy?: string;
  updatedAt?: string;
}

export interface BienGeneralMessage {
  id: string;
  senderId: string;
  senderName: string;
  message: string;
  attachmentPath?: string;
  attachmentName?: string;
  attachmentType?: string;
  attachmentSize?: number;
  attachmentUrl?: string;
  createdAt: string;
  editedAt?: string;
  deletedAt?: string;
  deletedBy?: string;
  deletedMessage?: string;
}

export interface VisitorAttendance {
  id: string;
  eventId: string;
  fullName: string;
  lodge: string;
  degree?: MasonicDegree;
  notes?: string;
  createdAt: string;
}

export interface PermanentVisitorAttendance {
  id: string;
  periodId: string;
  fullName: string;
  eventId: string;
  attended?: boolean;
}

export interface LodgeSettings {
  id: string;
  lodgeName: string;
  lodgeNumber: number;
  orient: string;
  rite: string;
  charterDate: string;
  regularMeetingDays: string;
  templeAddress: string;
  contactEmail: string;
  secretaryEmail: string;
  currentVenerableMaster?: string;
  currentSecretary?: string;
  currentSecretaryPhone?: string;
  privacyPolicyUrl?: string;
  updatedAt: string;
}

export interface OfficialVisitChecklistItem {
  id: number;
  title: string;
  description: string;
  completed: boolean;
  notes?: string;
  verifiedBy?: string;
  verifiedAt?: string;
}

export interface OfficialVisitSummary {
  activeMembersCount: number;
  regularMeetingsHeld: number;
  averageAttendancePercentage: number;
  approvedMinutesCount: number;
  pendingMinutesCount: number;
  checklistItemsCompleted: number;
  checklistTotalItems: number;
  charterStatus: 'valid' | 'pending';
  overallReadiness: number; // 0-100%
}

export interface Invitation {
  id: string;
  code: string;
  email?: string;
  degree: MasonicDegree;
  roleId: InstitutionalRoleCode;
  createdBy: string;
  expiresAt: string;
  isUsed: boolean;
  usedAt?: string;
  createdAt: string;
}

export interface AuditLog {
  id: string;
  action: string;
  entity: string;
  entityId?: string;
  userId: string;
  userEmail: string;
  details?: Record<string, unknown>;
  createdAt: string;
}
