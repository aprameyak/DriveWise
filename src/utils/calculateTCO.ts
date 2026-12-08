import { TCOInput, TCOOutput, CarData } from '../types';
import { dataService } from '../services/dataService';

/**
 * Linearly interpolates a per-mileage curve (used-car prices, maintenance
 * costs) at a given mileage.
 *
 * Edge-case behavior (deliberate):
 * - Mileage below the lowest sampled point returns that point's value.
 * - Mileage above the highest sampled point is **clamped** to the highest
 *   value. Extremely high annual mileages therefore scale fuel and
 *   insurance linearly while maintenance and depreciation saturate at the
 *   top of their curves — cars do not depreciate below zero, and the
 *   maintenance curve does not extrapolate past its sampled range.
 */
export function interpolateMileageCurve(obj: Record<string, number>, mileage: number): number {
  const keys = Object.keys(obj).map(Number).sort((a, b) => a - b);
  if (keys.length === 0) return 0;
  if (mileage <= keys[0]) return obj[keys[0]];
  if (mileage >= keys[keys.length - 1]) return obj[keys[keys.length - 1]];
  for (let i = 0; i < keys.length - 1; i++) {
    if (mileage >= keys[i] && mileage <= keys[i + 1]) {
      const x0 = keys[i], x1 = keys[i + 1];
      const y0 = obj[x0], y1 = obj[x1];
      return y0 + ((y1 - y0) * (mileage - x0)) / (x1 - x0);
    }
  }
  return obj[keys[0]];
}

/** Total lifetime mileage, or null when the inputs don't describe any driving. */
function lifetimeMileage(input: TCOInput): number | null {
  const miles = input.annualMileage * input.ownershipYears;
  if (!Number.isFinite(miles) || miles <= 0) return null;
  return miles;
}

export async function calculateTCO(input: TCOInput): Promise<TCOOutput | null> {
  try {
    const [cars, fuelPrices, insuranceRates, taxRates, zipToState] = await Promise.all([
      dataService.getCarData(),
      dataService.getFuelPrices(),
      dataService.getInsuranceRates(),
      dataService.getTaxRates(),
      dataService.getZipToStateMapping(),
    ]);

    const car: CarData | undefined = cars.find(
      c => c.make === input.make && c.model === input.model && c.year === input.year
    );
    
    if (!car) return null;

    // Guard the zero/negative-mileage edge case: cost-per-mile would divide by zero.
    const ownershipMiles = lifetimeMileage(input);
    if (ownershipMiles == null) return null;

    const state = zipToState[input.zipCode] || 'CA';
    const insuranceRate = insuranceRates.find(r => r.state === state) || insuranceRates[0];
    const taxRate = taxRates.find(r => r.state === state) || taxRates[0];

    const depreciation = car.msrp - interpolateMileageCurve(car.usedPrices, ownershipMiles);

    const fuelType = car.model.toLowerCase().includes('hybrid') ? 'electric' :
                     car.model.toLowerCase().includes('diesel') ? 'diesel' : 'gasoline';
    const fuelPrice = fuelPrices[fuelType];
    const fuel = ((input.annualMileage / car.mpg.combined) * fuelPrice * input.ownershipYears);

    const maintenance = interpolateMileageCurve(car.maintenanceByMileage, ownershipMiles);

    const insurancePerYear = insuranceRate.baseRate + 
                            (car.year * insuranceRate.perYearMultiplier) + 
                            (input.annualMileage * insuranceRate.perMileageMultiplier);
    const insurance = insurancePerYear * input.ownershipYears;

    const salesTax = input.purchasePrice * taxRate.salesTax;
    const annualTax = input.purchasePrice * taxRate.annualTax * input.ownershipYears;
    const registrationFees = taxRate.registrationFee * input.ownershipYears;
    const taxesAndFees = salesTax + annualTax + registrationFees;

    const resaleValue = interpolateMileageCurve(car.usedPrices, ownershipMiles);

    const totalCost = depreciation + fuel + maintenance + insurance + taxesAndFees - resaleValue;
    const costPerMile = totalCost / ownershipMiles;
    const costPerYear = totalCost / input.ownershipYears;

    return {
      totalCost,
      costPerMile,
      costPerYear,
      resaleValue,
      breakdown: {
        depreciation,
        fuel,
        insurance,
        maintenance,
        taxesAndFees,
      },
    };
  } catch (error) {
    console.error('Error calculating TCO:', error);
    return null;
  }
}

export function calculateTCOSync(input: TCOInput): TCOOutput | null {
  const car = require('../data/cars').ALL_CARS.find(
    (c: CarData) => c.make === input.make && c.model === input.model && c.year === input.year
  );
  
  if (!car) return null;

  // Guard the zero/negative-mileage edge case: cost-per-mile would divide by zero.
  const ownershipMiles = lifetimeMileage(input);
  if (ownershipMiles == null) return null;

  const zipToState = require('../data/zipToState').ZIP_TO_STATE;
  const state = zipToState[input.zipCode] || 'CA';

  const fuelPrice = 3.5;
  const insurancePerYear = car.insuranceByState[state] || 1600;
  const taxRate = 0.08;

  const depreciation = car.msrp - interpolateMileageCurve(car.usedPrices, ownershipMiles);

  const fuel = ((input.annualMileage / car.mpg) * fuelPrice * input.ownershipYears);

  const maintenance = interpolateMileageCurve(car.maintenanceByMileage, ownershipMiles);

  const insurance = insurancePerYear * input.ownershipYears;

  const taxesAndFees = (input.purchasePrice * taxRate) + (input.purchasePrice * 0.01 * input.ownershipYears);

  const resaleValue = interpolateMileageCurve(car.usedPrices, ownershipMiles);

  const totalCost = depreciation + fuel + maintenance + insurance + taxesAndFees - resaleValue;
  const costPerMile = totalCost / ownershipMiles;
  const costPerYear = totalCost / input.ownershipYears;

  return {
    totalCost,
    costPerMile,
    costPerYear,
    resaleValue,
    breakdown: {
      depreciation,
      fuel,
      insurance,
      maintenance,
      taxesAndFees,
    },
  };
} 