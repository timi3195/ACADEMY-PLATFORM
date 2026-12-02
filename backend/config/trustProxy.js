const parseTrustedProxyHops = (value) => {
  if (value === undefined) return false;
  if (typeof value !== "string" || !/^(0|[1-9]\d*)$/.test(value)) {
    throw new Error("TRUST_PROXY_HOPS must be a non-negative integer.");
  }

  const hops = Number(value);
  if (!Number.isSafeInteger(hops)) {
    throw new Error("TRUST_PROXY_HOPS must be a non-negative integer.");
  }

  return hops;
};

const configureTrustProxy = (app, value) => {
  const trustedProxyHops = parseTrustedProxyHops(value);
  app.set("trust proxy", trustedProxyHops);
  return trustedProxyHops;
};

module.exports = configureTrustProxy;
