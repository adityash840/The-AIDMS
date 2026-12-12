/** Petrol → EV switch calculator (pure maths; the LLM only writes the pitch). */
export type EvRates = { petrolPrice: number; electricityTariff: number; evKwhPerKm: number };

export function evSavings(monthlyKm: number, kmpl: number, r: EvRates) {
  const petrolPerMonth = (monthlyKm / Math.max(kmpl, 1)) * r.petrolPrice;
  const evPerMonth = monthlyKm * r.evKwhPerKm * r.electricityTariff;
  const savedPerMonth = petrolPerMonth - evPerMonth;
  return {
    petrolPerMonth: Math.round(petrolPerMonth),
    evPerMonth: Math.round(evPerMonth),
    savedPerMonth: Math.round(savedPerMonth),
    savedPerYear: Math.round(savedPerMonth * 12),
  };
}

/**
 * EV-switch candidates: petrol bikes old enough that an upgrade is credible
 * (≥4 years), or ≥2 years old and ridden hard (≥1,500 km/month). Never pitch
 * an upgrade to someone who bought a bike last year.
 */
export function isEvCandidate(v: { fuel_type: string; year: number; monthly_km: number | null }, now = new Date()) {
  if (v.fuel_type !== "PETROL") return false;
  const age = now.getFullYear() - v.year;
  return age >= 4 || (age >= 2 && (v.monthly_km ?? 0) >= 1500);
}
