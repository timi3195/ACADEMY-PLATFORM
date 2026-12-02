const USER_RESPONSE_FIELDS = [
  "_id",
  "name",
  "email",
  "emailVerified",
  "authProvider",
  "role",
  "plan",
  "subscriptionType",
  "subscriptionSemester",
  "subscriptionExpiresAt",
  "lecturerStatus",
  "lecturerProfile",
  "lecturerApplication",
  "marketplaceSuspended",
  "department",
  "matricNumber",
  "yearOfStudy",
  "semester",
  "coursesEnrolled",
  "quizzesAttempted",
  "lastLogin",
  "devices",
  "aiUsage",
  "preferences",
  "subscriptionFeatures",
  "createdAt",
  "updatedAt"
];

const toPlainObject = (value) => {
  if (!value || typeof value !== "object") return null;
  return typeof value.toObject === "function" ? value.toObject() : value;
};

const isSafeScalar = (value) =>
  value === null ||
  value === undefined ||
  ["string", "number", "boolean"].includes(typeof value) ||
  value instanceof Date ||
  typeof value?.toHexString === "function";

const pickFields = (source, fields) => {
  if (!source || typeof source !== "object") return undefined;
  const result = {};
  for (const field of fields) {
    if (Object.prototype.hasOwnProperty.call(source, field) && isSafeScalar(source[field])) {
      result[field] = typeof source[field]?.toHexString === "function"
        ? source[field].toHexString()
        : source[field];
    }
  }
  return result;
};

const toReferenceId = (value) => {
  if (value === null || value === undefined) return value;
  if (typeof value !== "object") return value;
  if (typeof value.toHexString === "function") return value.toHexString();
  const reference = toPlainObject(value);
  return reference?._id === undefined ? undefined : String(reference._id);
};

const sanitizeDepartment = (department) => {
  if (department === null || department === undefined || typeof department !== "object") {
    return department;
  }
  if (typeof department.toHexString === "function") return department.toHexString();

  const source = toPlainObject(department);
  const result = {};
  const id = toReferenceId(source?._id);
  if (id !== undefined) result._id = id;
  if (typeof source?.name === "string") result.name = source.name;
  if (typeof source?.code === "string") result.code = source.code;
  return result;
};

const sanitizeLecturerProfile = (profile) => {
  if (profile === null || profile === undefined) return profile;
  return pickFields(toPlainObject(profile), [
    "specialty",
    "bio",
    "institution",
    "experience"
  ]);
};

const sanitizeLecturerApplication = (application) => {
  if (application === null || application === undefined) return application;
  const source = toPlainObject(application);
  const result = pickFields(source, [
    "submittedAt",
    "reviewedAt",
    "rejectionReason",
    "approvedAt",
    "rejectedAt"
  ]) || {};

  for (const field of ["reviewedBy", "approvedBy", "rejectedBy"]) {
    if (Object.prototype.hasOwnProperty.call(source, field)) {
      result[field] = toReferenceId(source[field]);
    }
  }
  return result;
};

const sanitizePreferences = (preferences) => {
  if (preferences === null || preferences === undefined) return preferences;
  const source = toPlainObject(preferences);
  const result = pickFields(source, [
    "preferredLearningStyle",
    "studyHoursPerDay",
    "targetGPA"
  ]) || {};
  const notifications = toPlainObject(source?.notificationSettings);
  if (notifications) {
    result.notificationSettings = pickFields(notifications, [
      "dailyReminders",
      "performanceAlerts",
      "newResourcesNotification"
    ]);
  }
  return result;
};

const sanitizeNumericMetadata = (metadata, fields) => {
  if (metadata === null || metadata === undefined) return metadata;
  return pickFields(toPlainObject(metadata), fields);
};

const sanitizeUserForResponse = (userRecord) => {
  if (!userRecord) return null;

  const source = toPlainObject(userRecord);
  const safeUser = {};
  const nestedFields = new Set([
    "department",
    "lecturerProfile",
    "lecturerApplication",
    "coursesEnrolled",
    "quizzesAttempted",
    "devices",
    "aiUsage",
    "preferences",
    "subscriptionFeatures"
  ]);
  for (const field of USER_RESPONSE_FIELDS) {
    if (!Object.prototype.hasOwnProperty.call(source, field)) continue;
    if (nestedFields.has(field)) {
      safeUser[field] = source[field];
    } else if (field === "_id") {
      safeUser[field] = toReferenceId(source[field]);
    } else if (isSafeScalar(source[field])) {
      safeUser[field] = typeof source[field]?.toHexString === "function"
        ? source[field].toHexString()
        : source[field];
    }
  }

  if (Object.prototype.hasOwnProperty.call(safeUser, "department")) {
    safeUser.department = sanitizeDepartment(safeUser.department);
  }
  if (Object.prototype.hasOwnProperty.call(safeUser, "lecturerProfile")) {
    safeUser.lecturerProfile = sanitizeLecturerProfile(safeUser.lecturerProfile);
  }
  if (Object.prototype.hasOwnProperty.call(safeUser, "lecturerApplication")) {
    safeUser.lecturerApplication = sanitizeLecturerApplication(safeUser.lecturerApplication);
  }
  if (Object.prototype.hasOwnProperty.call(safeUser, "preferences")) {
    safeUser.preferences = sanitizePreferences(safeUser.preferences);
  }
  if (Object.prototype.hasOwnProperty.call(safeUser, "aiUsage")) {
    safeUser.aiUsage = sanitizeNumericMetadata(safeUser.aiUsage, [
      "messagesThisMonth",
      "dailyRequests",
      "dailyRequestDate",
      "monthlyRequests",
      "monthlyRequestMonth",
      "lastRequestAt",
      "notesProcessedThisMonth",
      "questionsExplainedThisMonth",
      "lastResetDate"
    ]);
  }
  if (Object.prototype.hasOwnProperty.call(safeUser, "subscriptionFeatures")) {
    safeUser.subscriptionFeatures = sanitizeNumericMetadata(safeUser.subscriptionFeatures, [
      "aiChatMessages",
      "notesPerMonth",
      "learningPathsPerCourse",
      "analyticsAccess"
    ]);
  }
  if (Array.isArray(safeUser.coursesEnrolled)) {
    safeUser.coursesEnrolled = safeUser.coursesEnrolled.map(toReferenceId).filter((id) => id !== undefined);
  }
  if (Array.isArray(safeUser.quizzesAttempted)) {
    safeUser.quizzesAttempted = safeUser.quizzesAttempted.map(toReferenceId).filter((id) => id !== undefined);
  }
  if (Array.isArray(safeUser.devices)) {
    safeUser.devices = safeUser.devices.filter((device) => typeof device === "string");
  }

  return safeUser;
};

module.exports = { sanitizeUserForResponse };
