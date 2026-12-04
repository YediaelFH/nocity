/**
 * Public surface for the ambient architecture workstream.
 */

export {
  awning,
  balcony,
  bayWindow,
  buildMass,
  chimney,
  cornice,
  dormer,
  floorPlan,
  flowerBox,
  hangingSign,
  offsetBoxes,
  pilaster,
  roofTerrace,
  shutter,
  storefront,
  stringCourse,
  stringLights,
  vine,
  waterTank,
  windowBay,
  arcade,
} from './facadeKit';
export type { MassResult, PlaceFacadeFeature, PlaceMassSeed, PlaceMassStyle, PlaceRoofStyle } from './facadeKit';
export { buildAmbientMass, buildAmbientRow, seedForVolume, LANE_CENTER_Z } from './ambient';
export type { AmbientMass } from './ambient';
export { buildLandmark } from './landmark';
export type { LandmarkMass } from './landmark';
