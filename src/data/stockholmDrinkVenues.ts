import { distanceMeters } from '../services/geo';
import type { Venue } from '../services/venueService';
import osmIndex from './stockholmOsmDrinkIndex.json';

// Small offline starter list, not a complete directory. Coordinates are address
// points from OpenStreetMap or the linked venue, which confirms the name and category.
const venues = [
  ['stjartilleriet', 'Stjärtilleriet', 'Artillerigatan 13', 59.33465, 18.08142, 'cocktail', 'https://stjartilleriet.se/'],
  ['uva', 'Uva Vinbar', 'Styrmansgatan 57', 59.33673, 18.08822, 'wine', 'https://www.aristokrog.se/uvavinbar'],
  ['tyge-sessil', 'Tyge & Sessil', 'Brahegatan 4', 59.33707, 18.07555, 'wine', 'https://tygesessil.se/'],
  ['dagges', 'Dagges Vinbar', 'Nybrogatan 25–27', 59.33547, 18.07790, 'wine', 'https://hotelvilladagmar.com/dagges/'],
  ['lucys', 'Lucy’s Flower Shop', 'Birger Jarlsgatan 20', 59.33658, 18.07201, 'cocktail', 'https://www.visitstockholm.com/o/lucys-flower-shop/'],
  ['roda-huset', 'Röda Huset', 'Malmskillnadsgatan 9', 59.33268, 18.06617, 'cocktail', 'https://rodahuset.nu/'],
  ['cork', 'Cork Vinbar', 'Stora Nygatan 22', 59.32443, 18.06878, 'wine', 'https://corkvinbar.se/'],
  ['man-in-the-moon', 'Man in the Moon', 'Tegnérgatan 2C', 59.34076, 18.06413, 'beer', 'https://www.visitstockholm.com/o/man-in-the-moon/'],
  ['munkbron', 'Munkbron', 'Lilla Nygatan 2', 59.32448, 18.06748, 'beer', 'https://munkbron.com/'],
  ['omnipollos-hatt', 'Omnipollos Hatt', 'Hökens gata 1A', 59.31804, 18.07220, 'beer', 'https://omnipollos-hatt.myshopify.com/'],
  ['mikkeller-sodermalm', 'Mikkeller Södermalm', 'Östgötagatan 33', 59.31486, 18.07650, 'beer', 'https://www.mikkeller.com/locations/mikkeller-soedermalm'],
  ['brewdog-kungsholmen', 'BrewDog Kungsholmen', 'Sankt Eriksgatan 56', 59.33624, 18.03420, 'beer', 'https://brewdog.com/pages/bars/kungsholmen'],
  ['lion-bar-gardet', 'Lion Bar Gärdet', 'Furusundsgatan 20', 59.34623, 18.10093, 'beer', 'https://lionbar.se/restauranger/lion-bar-gardet/'],
  ['tudor-arms', 'Tudor Arms', 'Grevgatan 31', 59.33497, 18.08542, 'beer', 'https://www.tudorarms.com/main.html'],
] as const;

export const WINE_COCKTAIL_RADIUS = 3000;

export function localDrinkVenues(
  lat: number,
  lon: number,
  radius: number,
  types: readonly ('beer' | 'wine' | 'cocktail')[],
): Venue[] {
  return venues.flatMap(([id, name, address, vLat, vLon, type]) => {
    const distance = distanceMeters(lat, lon, vLat, vLon);
    if (!types.includes(type) || !Number.isFinite(distance) || distance > radius) return [];
    return [{
      id: `stockholm-guide-${id}`, name, address, lat: vLat, lon: vLon, distance,
      source: 'stockholm-guide', _classified: type, _score: 12,
      isSpecificWine: type === 'wine', isSpecificCocktail: type === 'cocktail',
    }];
  }).sort((a, b) => a.distance - b.distance);
}

export const stockholmDrinkIndexDate = osmIndex.asOf;

export function stockholmOsmDrinkVenues(
  lat: number,
  lon: number,
  radius: number,
  types: readonly ('beer' | 'wine' | 'cocktail')[],
): Venue[] {
  return (osmIndex.venues as [string, string, number, number, string, string][]).flatMap<Venue>(
    ([id, name, vLat, vLon, category, address]) => {
      const isSpecificWine = types.includes('wine') && (category === 'wine' || category === 'both');
      const isSpecificCocktail = types.includes('cocktail') && (category === 'cocktail' || category === 'both');
      if (!isSpecificWine && !isSpecificCocktail) return [];
      const distance = distanceMeters(lat, lon, vLat, vLon);
      if (!Number.isFinite(distance) || distance > radius) return [];
      return [{
        id: `osm-${id}`, name, lat: vLat, lon: vLon, address: address || undefined, distance,
        source: 'osm-stockholm-index', _classified: isSpecificWine ? 'wine' : 'cocktail', _score: 9,
        isSpecificWine, isSpecificCocktail,
      }];
    },
  ).sort((a, b) => a.distance! - b.distance!);
}

export function initialStockholmDrinkVenues(
  lat: number,
  lon: number,
  radius: number,
  types: readonly ('beer' | 'wine' | 'cocktail')[],
): Venue[] {
  const guide = localDrinkVenues(lat, lon, radius, types);
  const known = new Set(guide.map(v => v.name.toLocaleLowerCase('sv')));
  return [...guide, ...stockholmOsmDrinkVenues(lat, lon, radius, types).filter(v => !known.has(v.name.toLocaleLowerCase('sv')))].slice(0, 12);
}
