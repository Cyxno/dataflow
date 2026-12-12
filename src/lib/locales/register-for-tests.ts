/** Test bootstrap: registers all dictionaries with the pure i18n core. */
import { registerDict } from '../i18n.js';
import { nl } from './nl.js';
import { de } from './de.js';
import { fr } from './fr.js';

registerDict('nl', nl);
registerDict('de', de);
registerDict('fr', fr);
