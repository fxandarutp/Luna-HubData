import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  hasValidCoords,
  parseGoogleMapsCoords,
  validateCoordinates,
} from './geo.ts';

describe('parseGoogleMapsCoords', () => {
  it('parses @lat,lng from standard Google Maps URL', () => {
    const res = parseGoogleMapsCoords(
      'https://www.google.com/maps/place/Kopi+Senja/@-6.260712,106.814123,17z/data=!3m1!4b1',
    );
    assert.deepEqual(res, { lat: -6.260712, lng: 106.814123 });
  });

  it('prefers exact pin !3d!4d coordinates over viewport @lat,lng', () => {
    const res = parseGoogleMapsCoords(
      'https://www.google.com/maps/place/Outlet/@-6.250000,106.800000,15z/data=!4m6!3m5!1s0x0!8m2!3d-6.261555!4d106.815777',
    );
    assert.deepEqual(res, { lat: -6.261555, lng: 106.815777 });
  });

  it('parses ?q=lat,lng including URL-encoded commas', () => {
    assert.deepEqual(
      parseGoogleMapsCoords('https://maps.google.com/?q=-7.257472,112.752088'),
      { lat: -7.257472, lng: 112.752088 },
    );
    assert.deepEqual(
      parseGoogleMapsCoords('https://maps.google.com/?q=-8.670458%2C115.212629'),
      { lat: -8.670458, lng: 115.212629 },
    );
  });

  it('parses ll=lat,lng query parameter', () => {
    assert.deepEqual(
      parseGoogleMapsCoords('https://maps.google.com/maps?f=q&ll=-6.917464,107.619123&z=14'),
      { lat: -6.917464, lng: 107.619123 },
    );
  });

  it('returns null for invalid ranges or unrelated strings', () => {
    assert.equal(parseGoogleMapsCoords('https://maps.google.com/?q=120.5,106.8'), null);
    assert.equal(parseGoogleMapsCoords('https://maps.google.com/?q=-6.2,200.5'), null);
    assert.equal(parseGoogleMapsCoords('not a url'), null);
    assert.equal(parseGoogleMapsCoords(''), null);
  });
});

describe('validateCoordinates', () => {
  it('accepts empty values as null optional fields', () => {
    assert.deepEqual(validateCoordinates('', ''), { valid: true, lat: null, lng: null });
    assert.deepEqual(validateCoordinates(null, null), { valid: true, lat: null, lng: null });
  });

  it('accepts valid Indonesia coordinates', () => {
    assert.deepEqual(validateCoordinates('-6.2088', '106.8456'), {
      valid: true,
      lat: -6.2088,
      lng: 106.8456,
    });
  });

  it('rejects out-of-range latitude and longitude', () => {
    assert.equal(validateCoordinates(95, 106.8).valid, false);
    assert.equal(validateCoordinates(-91, 106.8).valid, false);
    assert.equal(validateCoordinates(-6.2, 181).valid, false);
    assert.equal(validateCoordinates(-6.2, -185).valid, false);
  });

  it('rejects half-filled coordinate pairs', () => {
    assert.equal(validateCoordinates('-6.2', '').valid, false);
    assert.equal(validateCoordinates('', '106.8').valid, false);
  });
});

describe('hasValidCoords', () => {
  it('detects valid numeric coordinates accurately', () => {
    assert.equal(hasValidCoords({ latitude: -6.2, longitude: 106.8 }), true);
    assert.equal(hasValidCoords({ latitude: null, longitude: 106.8 }), false);
    assert.equal(hasValidCoords({ latitude: 99, longitude: 106.8 }), false);
  });
});
