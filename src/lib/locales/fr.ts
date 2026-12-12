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

  'editor.redoTitle': 'Rétablir (Ctrl+Shift+Z)',
  'editor.redoAria': 'Rétablir',
  'editor.toastRedone': 'Rétabli.',
  'dnd.dropHint': 'Déposez des fichiers ici pour les ajouter comme nouvelles feuilles',
  'dnd.invalidFiles': { one: '{count} fichier a été ignoré — seuls les fichiers CSV et Excel (.xlsx) peuvent être déposés.', other: '{count} fichiers ont été ignorés — seuls les fichiers CSV et Excel (.xlsx) peuvent être déposés.' },
  'dnd.xlsxOneAtATime': { one: '1 fichier Excel n’a pas été importé — déposez les fichiers Excel un par un.', other: '{count} fichiers Excel n’ont pas été importés — déposez les fichiers Excel un par un.' },
  'dnd.mixedNote': 'Les fichiers Excel d’un dépôt mixte ne sont pas importés — déposez-les un par un (les fichiers CSV ont été ouverts dans l’assistant de fusion).',
  'shortcuts.title': 'Raccourcis clavier',
  'shortcuts.undo': 'Annuler',
  'shortcuts.redo': 'Rétablir',
  'shortcuts.find': 'Rechercher dans les données',
  'shortcuts.export': 'Ouvrir la boîte d’export',
  'shortcuts.close': 'Fermer la boîte de dialogue ou le panneau',
  'shortcuts.help': 'Cet aperçu',
  'shortcuts.openAria': 'Afficher les raccourcis clavier',
  'shortcuts.note': 'Les raccourcis fonctionnent hors des champs de texte. Ctrl sous Windows/Linux, Cmd (⌘) sous macOS.',

  'save.saved': 'Enregistré',
  'save.savedAt': 'Enregistré à {time}',
  'save.dirty': 'Modifications non enregistrées',
  'save.saving': 'Enregistrement…',
  'save.failed': 'Échec de l’enregistrement — réessayer',
  'save.sessionOnly': 'Session uniquement (gros fichier)',

  'contextmenu.clear': 'Vider le contenu de la colonne',
  'contextmenu.type': 'Type de données',
  'contextmenu.freezeSoon': 'arrive en phase G',
  'contextmenu.clearConfirmTitle': 'Vider le contenu de la colonne',
  'contextmenu.clearConfirmMsg': 'Toutes les valeurs de « {label} » seront vidées. La colonne elle-même est conservée. Vous pouvez annuler ensuite.',
  'contextmenu.clearConfirmBtn': 'Vider la colonne',
  'editor.toastColumnCleared': 'Colonne « {label} » vidée.',

  'contextmenu.freeze': 'Figer la colonne',
  'contextmenu.buttonAria': 'Menu de colonne pour {label}',

  'contextmenu.freezeThrough': 'Figer jusqu’à cette colonne incluse',
  'contextmenu.unfreeze': 'Désengeler les colonnes',
};
