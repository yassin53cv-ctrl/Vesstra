// Same normalization as the store's tracking code (Arabic digits, 00/20 prefixes, leading zeros)
module.exports = (p) => {
  let d = String(p || "").replace(/[٠-٩]/g, (c) => c.charCodeAt(0) - 1632).replace(/\D/g, "");
  if (d.startsWith("00")) d = d.slice(2);
  if (d.startsWith("20") && d.length >= 12) d = d.slice(2);
  return d.replace(/^0+/, "");
};
