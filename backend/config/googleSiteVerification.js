const fs = require("fs");
const path = require("path");

const configureGoogleSiteVerification = (app, directory) => {
  if (!fs.existsSync(directory)) return false;

  const files = fs.readdirSync(directory, { withFileTypes: true })
    .filter((entry) => entry.isFile() && /\.html$/i.test(entry.name));

  if (files.length > 1) {
    throw new Error("Expected exactly one Google site verification HTML file.");
  }
  if (files.length === 0) return false;

  const filename = files[0].name;
  const publicFilename = filename.replace(/\s\(\d+\)(?=\.html$)/i, "");
  const filePath = path.join(directory, filename);
  app.get("/:verificationFilename", (req, res, next) => {
    if (req.params.verificationFilename !== publicFilename) return next();
    return res.type("html").sendFile(filePath);
  });
  return true;
};

module.exports = configureGoogleSiteVerification;
