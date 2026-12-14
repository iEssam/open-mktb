export function isDefinitiveRejection(error:unknown):boolean {
  const code=(error as {code?:unknown})?.code;
  if(typeof code!=="string") return false;
  if(/^PGRST3[0-9]{2}$/.test(code)) return false;
  return /^(22|23|42|P0)[0-9A-Z]{3}$/.test(code) || ["PT409","40001","40P01"].includes(code) || /^PGRST[12][0-9]{2}$/.test(code);
}
