import type { ApprovedToolName } from "@/lib/ai-tools";

/**
 * Deterministic Chat Intent Routing.
 * Maps cleaned user messages and explicit client requested tools to approved backend tools.
 * Invariant: An attendance inquiry that merely mentions "students" or "below 75%"
 * must NOT trigger get_student_count.
 */
export function resolveChatIntents(
  cleanMessage: string,
  clientRequested: string[] = [],
  _isPlatformOwner: boolean = false,
): ApprovedToolName[] {
  const requestedTools: ApprovedToolName[] = [];

  // 1. Platform-wide intent recognition (independent of caller role)
  const isPlatformQuery =
    /\b(?:platform|system|mrr|institutes|tenants|cross-tenant|across all institutes|across institutes|subscription distribution|ai-credit|ai credits)\b/i.test(cleanMessage);

  const isOverallSummary = /\b(?:overall|overview|performance|kpi)\b/i.test(cleanMessage);

  if (
    clientRequested.includes("get_platform_metrics") ||
    isPlatformQuery
  ) {
    requestedTools.push("get_platform_metrics");
  }

  // 2. Attendance intent
  const isAttendanceQuery =
    clientRequested.includes("get_attendance_summary") ||
    clientRequested.includes("get_student_attendance_details") ||
    /\b(?:attendance|absent|present|late|excused|register)\b/i.test(cleanMessage);

  const isStudentAttendanceDetailsQuery =
    clientRequested.includes("get_student_attendance_details") ||
    (isAttendanceQuery &&
      /\b(?:below|threshold|individual|percentage|detail|details|who|which student|records|dates|75%|75 percent)\b/i.test(cleanMessage));

  // 3. Student census intent:
  // Detect if query explicitly refers to platform-wide student counts (e.g. "total students across all institutes")
  const hasPlatformStudentRef =
    /\b(?:students?|total students?)\s+(?:across|in all|on the platform|platform-wide)\b/i.test(cleanMessage) ||
    /\bplatform[- ]wide\s+(?:students?|student statistics|census)\b/i.test(cleanMessage);

  // Detect genuine institute student census requests
  const hasInstituteSpecificStudentKeywords =
    /\b(?:how many students|student count|count of students|enrol|enrolled|enrolment|census|strength|breakdown by class|class breakdown|in my institute|in our institute|in this institute)\b/i.test(cleanMessage);

  const hasGeneralTotalStudents = /\btotal students\b/i.test(cleanMessage);

  const isStudentCensusQuery =
    clientRequested.includes("get_student_count") ||
    hasInstituteSpecificStudentKeywords ||
    (hasGeneralTotalStudents && !hasPlatformStudentRef) ||
    (!isAttendanceQuery && !isPlatformQuery && /\b(?:student|students)\b/i.test(cleanMessage));

  // Support mixed requests: schedule institute tools when their specific intent is present
  if (isOverallSummary || isStudentCensusQuery) {
    requestedTools.push("get_student_count");
  }

  if (isOverallSummary || isAttendanceQuery) {
    requestedTools.push("get_attendance_summary");
  }

  if (isStudentAttendanceDetailsQuery) {
    requestedTools.push("get_student_attendance_details");
  }

  if (
    clientRequested.includes("get_outstanding_fee_summary") ||
    isOverallSummary ||
    /\b(?:fee|fees|dues|invoice|invoices|outstanding|delinquen|balance|collection)\b/i.test(cleanMessage)
  ) {
    requestedTools.push("get_outstanding_fee_summary");
  }

  return requestedTools;
}
