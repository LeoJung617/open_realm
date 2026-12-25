/**
 * Pixel glyph pictures. Letters are palette entries (see GLYPH_PALETTE in icons.ts), '.' is empty.
 * A picture is 16 rows of 16 letters, or 16 rows of 8 letters for a left half that is mirrored (the mirrored
 * half is darkened one step, so the light seems to come from the left; a first line '@flat' turns that off).
 * '=id ab cd' re-uses another picture with letters swapped (a becomes b, c becomes d); a trailing '<' flips it.
 * The dark outline around every shape is added when the sheet is painted.
 */
import { GLYPHS_A } from './glyphs-a';
import { GLYPHS_B } from './glyphs-b';
import { GLYPHS_C } from './glyphs-c';

export const GLYPHS: Record<string, string> = { ...GLYPHS_A, ...GLYPHS_B, ...GLYPHS_C };
