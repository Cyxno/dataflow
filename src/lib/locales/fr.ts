import type { TranslationDict } from './en.js';

/**
 * Français — Phase A : chrome + paramètres de langue uniquement.
 * Les clés manquantes retombent sur l’anglais (voir translate()).
 */
export const fr: Partial<TranslationDict> = {
  'app.tagline': 'Des données brutes aux tableurs soignés',
  'app.filesStay': 'Vos fichiers restent sur votre appareil',
  'app.home': 'Accueil SheetSlicer',
  'app.themeDark': 'Passer au thème sombre',
  'app.themeLight': 'Passer au thème clair',
  'app.darkMode': 'Mode sombre',
  'app.lightMode': 'Mode clair',
  'app.language': 'Langue',

  'common.cancel': 'Annuler',
  'common.close': 'Fermer',
  'common.back': 'Retour',
  'common.apply': 'Appliquer',
  'common.delete': 'Supprimer',
  'common.save': 'Enregistrer',
  'common.remove': 'Retirer',
  'common.loading': 'Chargement…',

  'dialog.confirm': 'Confirmer',
};
