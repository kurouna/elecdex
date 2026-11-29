/**
 * The cities along the ORBIT pane's header. The observer itself, and the clock faces, are
 * shared with SKY in widgets/common/observer.ts.
 */

export interface ClockCity {
  code: string
  name: string
  timeZone: string
  lat: number
  lon: number
}

/**
 * Round the world from mission control in Houston, one city to a few hours,
 * with the half-hour zone of India among them.
 */
export const CLOCK_CITIES: readonly ClockCity[] = [
  { code: 'LAX', name: 'Los Angeles', timeZone: 'America/Los_Angeles', lat: 34.05, lon: -118.24 },
  { code: 'HOU', name: 'Houston', timeZone: 'America/Chicago', lat: 29.76, lon: -95.37 },
  { code: 'NYC', name: 'New York', timeZone: 'America/New_York', lat: 40.71, lon: -74.01 },
  { code: 'LON', name: 'London', timeZone: 'Europe/London', lat: 51.51, lon: -0.13 },
  { code: 'MOW', name: 'Moscow', timeZone: 'Europe/Moscow', lat: 55.76, lon: 37.62 },
  { code: 'DEL', name: 'Delhi', timeZone: 'Asia/Kolkata', lat: 28.61, lon: 77.21 },
  { code: 'BJS', name: 'Beijing', timeZone: 'Asia/Shanghai', lat: 39.91, lon: 116.4 },
  { code: 'TYO', name: 'Tokyo', timeZone: 'Asia/Tokyo', lat: 35.68, lon: 139.69 },
  { code: 'SYD', name: 'Sydney', timeZone: 'Australia/Sydney', lat: -33.87, lon: 151.21 },
]
