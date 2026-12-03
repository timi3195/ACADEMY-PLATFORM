const fs = require("node:fs/promises");
const path = require("node:path");

const mimeTypesByExtension = Object.freeze({
  ".doc": "application/msword",
  ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ".gif": "image/gif",
  ".jpeg": "image/jpeg",
  ".jpg": "image/jpeg",
  ".pdf": "application/pdf",
  ".png": "image/png",
  ".ppt": "application/vnd.ms-powerpoint",
  ".pptx": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  ".txt": "text/plain"
});

const signaturesByExtension = {
  ".doc": Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]),
  ".docx": Buffer.from([0x50, 0x4b, 0x03, 0x04]),
  ".gif": [Buffer.from("GIF87a"), Buffer.from("GIF89a")],
  ".jpeg": Buffer.from([0xff, 0xd8, 0xff]),
  ".jpg": Buffer.from([0xff, 0xd8, 0xff]),
  ".pdf": Buffer.from("%PDF-"),
  ".png": Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  ".ppt": Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]),
  ".pptx": Buffer.from([0x50, 0x4b, 0x03, 0x04])
};

const getPastQuestionMimeTypeByFilename = (filename) => {
  const extension = path.extname(String(filename || "")).toLowerCase();
  return mimeTypesByExtension[extension] || null;
};

const hasExpectedSignature = (extension, header) => {
  const signature = signaturesByExtension[extension];
  if (!signature) return extension === ".txt";
  if (Array.isArray(signature)) {
    return signature.some((candidate) => header.subarray(0, candidate.length).equals(candidate));
  }
  if (extension === ".pdf") return header.indexOf(signature) !== -1;
  return header.subarray(0, signature.length).equals(signature);
};

const validatePastQuestionUpload = async (file) => {
  if (!file || typeof file.path !== "string") return null;

  const extension = path.extname(String(file.originalname || "")).toLowerCase();
  const mimeType = mimeTypesByExtension[extension];
  if (!mimeType) return null;

  const handle = await fs.open(file.path, "r");
  try {
    const header = Buffer.alloc(1024);
    const { bytesRead } = await handle.read(header, 0, header.length, 0);
    const fileHeader = header.subarray(0, bytesRead);
    return hasExpectedSignature(extension, fileHeader) ? mimeType : null;
  } finally {
    await handle.close();
  }
};

module.exports = {
  getPastQuestionMimeTypeByFilename,
  validatePastQuestionUpload
};
