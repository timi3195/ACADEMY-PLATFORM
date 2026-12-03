const test = require("node:test");
const assert = require("node:assert/strict");
const os = require("node:os");
const path = require("node:path");
const fs = require("node:fs/promises");
const {
  getPastQuestionMimeTypeByFilename,
  validatePastQuestionUpload
} = require("../services/pastQuestionFileValidation");

const createUpload = async (t, filename, content, mimetype = "text/html") => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "past-question-validation-"));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const filePath = path.join(directory, filename);
  await fs.writeFile(filePath, content);
  return { originalname: filename, path: filePath, mimetype };
};

test("derives supported past-question MIME types from filenames, not client declarations", async (t) => {
  const validUploads = [
    ["paper.pdf", Buffer.from("%PDF-1.7\n"), "application/pdf"],
    ["paper.png", Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), "image/png"],
    ["paper.jpeg", Buffer.from([0xff, 0xd8, 0xff]), "image/jpeg"],
    ["paper.gif", Buffer.from("GIF89a"), "image/gif"]
  ];

  for (const [filename, content, expectedMimeType] of validUploads) {
    const upload = await createUpload(t, filename, content, "text/html");
    assert.equal(await validatePastQuestionUpload(upload), expectedMimeType);
  }
});

test("rejects HTML and SVG payloads disguised as supported document formats", async (t) => {
  const disguisedPdf = await createUpload(t, "paper.pdf", Buffer.from("<html>unsafe</html>"));
  const disguisedImage = await createUpload(t, "paper.png", Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'></svg>"));
  const unsupportedSvg = await createUpload(t, "paper.svg", Buffer.from("<svg></svg>"));

  assert.equal(await validatePastQuestionUpload(disguisedPdf), null);
  assert.equal(await validatePastQuestionUpload(disguisedImage), null);
  assert.equal(await validatePastQuestionUpload(unsupportedSvg), null);
});

test("maps legacy Office file extensions to fixed non-user-controlled MIME types", () => {
  assert.equal(
    getPastQuestionMimeTypeByFilename("paper.docx"),
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
  );
  assert.equal(getPastQuestionMimeTypeByFilename("paper.html"), null);
});
