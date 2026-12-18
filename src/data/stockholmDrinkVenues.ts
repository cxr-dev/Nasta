import { distanceMeters } from '../services/geo';
import type { Venue } from '../services/venueService';

// Small offline starter list, not a complete directory. Coordinates are address
// points from OpenStreetMap; the linked venues confirm the name and category.
const venues = [
  ['stjartilleriet', 'Stjärtilleriet', 'Artillerigatan 13', 59.33465, 18.08142, 'cocktail', 'https://stjartilleriet.se/'],
  ['uva', 'Uva Vinbar', 'Styrmansgatan 57', 59.33673, 18.08822, 'wine', 'https://www.aristokrog.se/uvavinbar'],
  ['tyge-sessil', 'Tyge & Sessil', 'Brahegatan 4', 59.33707, 18.07555, 'wine', 'https://tygesessil.se/'],
  ['dagges', 'Dagges Vinbar', 'Nybrogatan 25–27', 59.33547, 18.07790, 'wine', 'https://hotelvilladagmar.com/dagges/'],
  ['lucys', 'Lucy’s Flower Shop', 'Birger Jarlsgatan 20', 59.33658, 18.07201, 'cocktail', 'https://www.visitstockholm.com/o/lucys-flower-shop/'],
  ['roda-huset', 'Röda Huset', 'Malmskillnadsgatan 9', 59.33268, 18.06617, 'cocktail', 'https://rodahuset.nu/'],
  ['cork', 'Cork Vinbar', 'Stora Nygatan 22', 59.32443, 18.06878, 'wine', 'https://corkvinbar.se/'],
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
