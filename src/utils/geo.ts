export interface ParsedCoords {
  lat: number;
  lng: number;
}

export interface CoordinateValidationResult {
  valid: boolean;
  error?: string;
  lat: number | null;
  lng: number | null;
}

function roundCoord(value: number): number {
  return Math.round(value * 1_000_000) / 1_000_000;
}

export function isValidLatLng(lat: number, lng: number): boolean {
  return (
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= -90 &&
    lat <= 90 &&
    lng >= -180 &&
    lng <= 180
  );
}

export function hasValidCoords(record: {
  latitude: number | null | undefined;
  longitude: number | null | undefined;
}): record is { latitude: number; longitude: number } {
  return (
    typeof record.latitude === 'number' &&
    typeof record.longitude === 'number' &&
    isValidLatLng(record.latitude, record.longitude)
  );
}

/**
 * Purely client-side Google Maps URL coordinate parser (zero external API calls).
 * Supports @lat,lng, ?q=lat,lng, &ll=lat,lng, ?query=lat,lng, and !3d<lat>!4d<lng> patterns.
 */
export function parseGoogleMapsCoords(rawInput: string): ParsedCoords | null {
  const input = (rawInput || '').trim();
  if (!input) return null;

  let decoded = input;
  try {
    decoded = decodeURIComponent(input);
  } catch {
    decoded = input;
  }

  const patterns: RegExp[] = [
    // Exact pin coordinate in Google Maps place URLs (!3d<lat>!4d<lng>)
    /!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/i,
    // Viewport/place coordinate (@lat,lng)
    /@(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)/,
    // Query parameter (?q=lat,lng or &q=lat,lng or ?query=lat,lng)
    /[?&](?:q|query|daddr|saddr|center)=\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)/i,
    // ll parameter (?ll=lat,lng or &ll=lat,lng)
    /[?&]ll=\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)/i,
  ];

  for (const regex of patterns) {
    const match = regex.exec(decoded);
    if (!match) continue;
    const lat = Number(match[1]);
    const lng = Number(match[2]);
    if (isValidLatLng(lat, lng)) {
      return { lat: roundCoord(lat), lng: roundCoord(lng) };
    }
  }

  return null;
}

/**
 * Validates optional Latitude / Longitude inputs strictly within [-90, 90] and [-180, 180].
 */
export function validateCoordinates(
  rawLat: number | string | null | undefined,
  rawLng: number | string | null | undefined,
): CoordinateValidationResult {
  const latStr = rawLat === null || rawLat === undefined ? '' : String(rawLat).trim();
  const lngStr = rawLng === null || rawLng === undefined ? '' : String(rawLng).trim();

  if (!latStr && !lngStr) {
    return { valid: true, lat: null, lng: null };
  }

  if (latStr && !lngStr) {
    return {
      valid: false,
      error: 'Please enter both Latitude and Longitude, or leave both empty.',
      lat: null,
      lng: null,
    };
  }
  if (!latStr && lngStr) {
    return {
      valid: false,
      error: 'Please enter both Latitude and Longitude, or leave both empty.',
      lat: null,
      lng: null,
    };
  }

  const lat = Number(latStr);
  const lng = Number(lngStr);

  if (!Number.isFinite(lat) || lat < -90 || lat > 90) {
    return {
      valid: false,
      error: 'Latitude must be a valid number between -90 and 90.',
      lat: null,
      lng: null,
    };
  }
  if (!Number.isFinite(lng) || lng < -180 || lng > 180) {
    return {
      valid: false,
      error: 'Longitude must be a valid number between -180 and 180.',
      lat: null,
      lng: null,
    };
  }

  return { valid: true, lat: roundCoord(lat), lng: roundCoord(lng) };
}
