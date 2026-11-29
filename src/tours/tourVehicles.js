export const TEMPO_TRAVELLER_VEHICLE = {
  id: "tempo",
  label: "Tempo Traveller",
  category: "Group travel",
  passengers: 12,
  luggage: null,
};

export function getTourVehicleOptions(vehicles) {
  return vehicles.some((vehicle) => vehicle.id === TEMPO_TRAVELLER_VEHICLE.id)
    ? vehicles
    : [...vehicles, TEMPO_TRAVELLER_VEHICLE];
}
