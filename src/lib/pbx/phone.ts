export function phoneTarget(raw:string):string|null {
  if (!/^[+()\d.\s-]+$/.test(raw)) return null;
  const target=raw.replace(/[()\s.-]/g,"").replace(/^(?:\+31|0031)0?/,"0");
  if (target==="201" || target==="202") return target;
  if (!/^0(?:[1-7]\d{8}|8[58]\d{7})$/.test(target)) return null;
  return target;
}
export function webPhoneAllowed(userId:string|undefined,allowedId:string|undefined) {
  return Boolean(userId && allowedId && userId===allowedId);
}

export function deskAllowed(id:string|undefined, configured:string|undefined) {
  if (!id || !configured) return false;
  const ids=configured.split(",").map(value=>value.trim());
  return ids.length<=3 && ids.every(v=>/^[a-zA-Z0-9_-]{1,80}$/.test(v)) && ids.includes(id);
}
