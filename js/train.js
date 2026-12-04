export class Train {
  constructor(stations) {
    this.stations = stations;
    this.currentStationIndex = 0;
    this.traveledDistance = 0;
    this.currentSpeed = 0;
  }
  reset() {
    this.currentStationIndex = 0;
    this.traveledDistance = 0;
    this.currentSpeed = 0;
  }
  setSpeed(speed) {
    if (this.isFinished() && speed > 0) {
      this.reset();
    }
    this.currentSpeed = speed;
  }
  isFinished() {
    return this.currentStationIndex >= this.stations.length - 1;
  }
  update(gameDeltaSeconds) {
    if (this.currentSpeed <= 0 || this.isFinished()) {
      return null;
    }
    const distanceStep = (this.currentSpeed / 3600) * gameDeltaSeconds;
    this.traveledDistance += distanceStep;
    const nextStation = this.stations[this.currentStationIndex + 1];
    if (this.traveledDistance >= nextStation.distance) {
      this.currentStationIndex++;
      if (this.isFinished()) {
        this.currentSpeed = 0;
        return {
          type: "terminal",
          station: nextStation
        };
      }
      return {
        type: "arrive",
        station: nextStation
      };
    }
    return null;
  }
  getStatus() {
    const currentStation = this.stations[this.currentStationIndex];
    if (this.isFinished()) {
      return {
        route: `${currentStation.name}（終点）`,
        schedule: "到着済",
        remainingDistance: 0,
        speed: this.currentSpeed
      };
    }
    const nextStation = this.stations[this.currentStationIndex + 1];
    const remaining = Math.max(0, nextStation.distance - this.traveledDistance);
    return {
      route: `${currentStation.name} ➔ ${nextStation.name}`,
      schedule: `${nextStation.name} ${nextStation.arrival}着`,
      remainingDistance: remaining,
      speed: this.currentSpeed
    };
  }
}