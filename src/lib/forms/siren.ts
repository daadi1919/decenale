/** Contrôles de format SIREN (9 chiffres) / SIRET (14 chiffres) par l'algorithme de Luhn. */

export const onlyDigits = (v: string) => v.replace(/\D/g, '');

function luhn(num: string): boolean {
  let sum = 0;
  for (let i = 0; i < num.length; i++) {
    let d = Number(num[num.length - 1 - i]);
    if (i % 2 === 1) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
  }
  return sum % 10 === 0;
}

// Les établissements de La Poste (SIREN 356000000) dérogent à la clé de Luhn sur le SIRET.
const LA_POSTE = '356000000';

export function isValidSiren(value: string): boolean {
  const n = onlyDigits(value);
  return n.length === 9 && luhn(n);
}

export function isValidSiret(value: string): boolean {
  const n = onlyDigits(value);
  if (n.length !== 14) return false;
  if (n.startsWith(LA_POSTE)) return [...n].reduce((s, c) => s + Number(c), 0) % 5 === 0;
  return luhn(n);
}

export function isValidSirenOrSiret(value: string): boolean {
  const n = onlyDigits(value);
  return n.length === 9 ? isValidSiren(n) : n.length === 14 ? isValidSiret(n) : false;
}

export function formatSiren(value: string): string {
  const n = onlyDigits(value).slice(0, 14);
  return [n.slice(0, 3), n.slice(3, 6), n.slice(6, 9), n.slice(9)].filter(Boolean).join(' ');
}
