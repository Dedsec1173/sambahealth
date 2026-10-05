// ignore: unused_import
import 'package:intl/intl.dart' as intl;
import 'app_localizations.dart';

// ignore_for_file: type=lint

/// The translations for French (`fr`).
class AppLocalizationsFr extends AppLocalizations {
  AppLocalizationsFr([String locale = 'fr']) : super(locale);

  @override
  String get appTitle => 'Samba Health';

  @override
  String get hospitalDigitalWallet => 'Portefeuille santé hospitalier';

  @override
  String get brandQuote => 'Je suis parce que nous sommes.';

  @override
  String get navWallet => 'Portefeuille';

  @override
  String get navRecords => 'Dossier';

  @override
  String get navInbox => 'Messages';

  @override
  String get navConsent => 'Consentement';

  @override
  String get navProfile => 'Profil';

  @override
  String get welcomeBack => 'Bon retour';

  @override
  String welcomeBackNamed(String name) {
    return 'Bon retour, $name';
  }

  @override
  String get signInSubtitle =>
      'Connectez-vous avec votre téléphone et votre code PIN. Mobile et web partagent le même portefeuille.';

  @override
  String get phoneLabel => 'Téléphone';

  @override
  String get pinLabel => 'Code PIN à 6 chiffres';

  @override
  String get signIn => 'Se connecter';

  @override
  String get signingIn => 'Connexion…';

  @override
  String get createNewWallet => 'Créer un nouveau portefeuille';

  @override
  String get errorEnterPhone => 'Saisissez votre numéro de téléphone.';

  @override
  String get errorEnterPin => 'Saisissez votre code PIN à 6 chiffres.';

  @override
  String get language => 'Langue';

  @override
  String get languageEnglish => 'Anglais';

  @override
  String get languageFrench => 'Français';

  @override
  String get switchToFrench => 'Français';

  @override
  String get switchToEnglish => 'English';

  @override
  String get createWalletTitle => 'Créer votre portefeuille';

  @override
  String get createWalletSubtitle =>
      'Profil clinique complet pour l’usage hospitalier';

  @override
  String get createWalletIntro =>
      'Les médecins ont besoin d’une identité et de bases cliniques exactes avant de vous soigner en sécurité.';

  @override
  String get identitySection => 'Identité';

  @override
  String get identityHint =>
      'Qui vous êtes, pour que les cliniques retrouvent le bon portefeuille.';

  @override
  String get fullNameLabel => 'Nom complet';

  @override
  String get dateOfBirthLabel => 'Date de naissance';

  @override
  String get selectDateOfBirth => 'Choisir la date de naissance';

  @override
  String get sexLabel => 'Sexe';

  @override
  String get sexFemale => 'Femme';

  @override
  String get sexMale => 'Homme';

  @override
  String get sexOther => 'Autre';

  @override
  String get sexUnspecified => 'Préfère ne pas dire';

  @override
  String get cityLabel => 'Ville';

  @override
  String get clinicalBasics => 'Bases cliniques';

  @override
  String get clinicalBasicsHint =>
      'Partagées avec les cliniciens autorisés après votre consentement.';

  @override
  String get bloodGroupLabel => 'Groupe sanguin';

  @override
  String get allergiesLabel => 'Allergies connues';

  @override
  String get allergiesHint => 'Pénicilline, arachides…';

  @override
  String get conditionsLabel => 'Maladies chroniques';

  @override
  String get conditionsHint => 'Hypertension, asthme…';

  @override
  String get emergencySection => 'Contact d’urgence';

  @override
  String get emergencyNameLabel => 'Nom du contact';

  @override
  String get emergencyPhoneLabel => 'Téléphone du contact';

  @override
  String get securitySection => 'Sécurité';

  @override
  String get confirmPinLabel => 'Confirmer le PIN';

  @override
  String get acceptTerms => 'J’accepte les conditions d’utilisation';

  @override
  String get readTerms => 'Lire les conditions';

  @override
  String get createWalletCta => 'Créer le portefeuille';

  @override
  String get creatingWallet => 'Création…';

  @override
  String get alreadyHaveWallet =>
      'Vous avez déjà un portefeuille ? Se connecter';

  @override
  String get errorFullName => 'Saisissez votre nom complet.';

  @override
  String get errorValidPhone => 'Saisissez un numéro de téléphone valide.';

  @override
  String get errorSelectBirth => 'Sélectionnez votre date de naissance.';

  @override
  String get errorEnterCity => 'Saisissez votre ville.';

  @override
  String get errorSelectBlood => 'Sélectionnez votre groupe sanguin.';

  @override
  String get errorChoosePin => 'Choisissez un code PIN à 6 chiffres.';

  @override
  String get errorPinMismatch => 'Les codes PIN ne correspondent pas.';

  @override
  String get errorAcceptTerms => 'Acceptez les conditions pour continuer.';

  @override
  String get dateOfBirthHelp => 'Date de naissance';

  @override
  String get termsTitle => 'Conditions d’utilisation';

  @override
  String get termsBody =>
      'Samba Health est un portefeuille de santé numérique qui conserve vos consultations, ordonnances, résultats de laboratoire et vaccinations. L’application vous aide à consulter votre dossier, gérer les consentements d’accès et recevoir des explications en langage simple.';

  @override
  String get termsClose => 'J’ai compris';

  @override
  String helloNamed(String name) {
    return 'Bonjour $name';
  }

  @override
  String get goOnline => 'Passer en ligne';

  @override
  String get goOffline => 'Passer hors ligne';

  @override
  String get healthSummary => 'Résumé santé';

  @override
  String bloodGroupChip(String type) {
    return 'Groupe $type';
  }

  @override
  String get latestVisit => 'Dernière consultation';

  @override
  String get noVisitYet =>
      'Aucune consultation pour l’instant. Une note clinique apparaîtra ici.';

  @override
  String get quickActions => 'Actions rapides';

  @override
  String get shareCode => 'Code de partage';

  @override
  String get askCompanion => 'Demander au compagnon';

  @override
  String get medicines => 'Médicaments';

  @override
  String get labs => 'Analyses';

  @override
  String get todayLabel => 'AUJOURD’HUI';

  @override
  String get nextAppointment => 'Prochain rendez-vous';

  @override
  String get noClinicianBooked => 'Aucun clinicien réservé';

  @override
  String get bookVisitWithDoctor => 'Prenez rendez-vous avec votre médecin';

  @override
  String get bookAppointment => 'Prendre rendez-vous';

  @override
  String get changeAppointment => 'Modifier le rendez-vous';

  @override
  String todayDate(String date) {
    return 'Aujourd’hui · $date';
  }

  @override
  String get bookVisitTitle => 'Prendre rendez-vous';

  @override
  String get bookVisitSubtitle =>
      'Rechercher dans l’annuaire public des médecins';

  @override
  String get findDoctor => 'Trouver un médecin';

  @override
  String get findDoctorHint =>
      'Les profils enregistrés sur Samba Health sont publics pour les patients.';

  @override
  String get searchDoctorHint => 'Rechercher nom, spécialité ou établissement';

  @override
  String get noDoctorsMatch =>
      'Aucun médecin ne correspond. Demandez à un clinicien de s’inscrire sur le portail médecins.';

  @override
  String get whenAndWhy => 'Quand et pourquoi';

  @override
  String get appointmentDay => 'Jour du rendez-vous';

  @override
  String get appointmentTime => 'Heure du rendez-vous';

  @override
  String get reasonForVisit => 'Motif de la visite';

  @override
  String bookingWith(String name, String facility) {
    return 'Réservation avec $name à $facility';
  }

  @override
  String get confirmAppointment => 'Confirmer le rendez-vous';

  @override
  String get booking => 'Réservation…';

  @override
  String get selectDoctorFirst =>
      'Recherchez et sélectionnez d’abord un médecin.';

  @override
  String get pickFutureTime => 'Choisissez une horaire dans le futur.';

  @override
  String visitBookedWith(String name) {
    return 'Visite réservée avec $name';
  }

  @override
  String get generalConsultation => 'Consultation générale';

  @override
  String get consultation => 'Consultation';

  @override
  String yearsExperience(int years) {
    return '$years ans d’expérience';
  }

  @override
  String get recordsTitle => 'Dossier de santé';

  @override
  String get recordsSubtitle => 'Consultations, médicaments, analyses et plus';

  @override
  String get filterAll => 'Tout';

  @override
  String get filterVisits => 'Consultations';

  @override
  String get filterMedicines => 'Médicaments';

  @override
  String get filterLabs => 'Analyses';

  @override
  String get filterVaccines => 'Vaccins';

  @override
  String get noRecords => 'Aucun enregistrement dans ce filtre pour l’instant.';

  @override
  String get recordDetail => 'Détail de l’acte';

  @override
  String get integrity => 'Intégrité';

  @override
  String get facility => 'Établissement';

  @override
  String get clinician => 'Clinicien';

  @override
  String get summary => 'Résumé';

  @override
  String get inboxTitle => 'Messages';

  @override
  String get inboxSubtitle => 'Échanges avec vos cliniciens';

  @override
  String get noThreads =>
      'Aucune conversation. Écrivez à un médecin pour commencer.';

  @override
  String get messageDoctor => 'Écrire à un médecin';

  @override
  String get newMessageTitle => 'Nouveau message';

  @override
  String get chooseDoctor => 'Choisir un médecin';

  @override
  String get messageBody => 'Votre message';

  @override
  String get send => 'Envoyer';

  @override
  String get sending => 'Envoi…';

  @override
  String get typeMessage => 'Écrire un message';

  @override
  String unreadCount(int count) {
    return '$count non lus';
  }

  @override
  String get consentTitle => 'Consentement';

  @override
  String get consentSubtitle => 'Contrôlez qui peut ouvrir votre portefeuille';

  @override
  String get activeGrants => 'Partages actifs';

  @override
  String get noGrants =>
      'Aucun partage actif. Créez un code pour votre médecin.';

  @override
  String get createShareCode => 'Créer un code de partage';

  @override
  String get revoke => 'Révoquer';

  @override
  String get shareCodeTitle => 'Partager avec un médecin';

  @override
  String get shareCodeHint =>
      'Montrez ce code à votre clinicien. Il expire après usage ou délai.';

  @override
  String get copyCode => 'Copier le code';

  @override
  String get codeCopied => 'Code de partage copié';

  @override
  String get close => 'Fermer';

  @override
  String get companionTitle => 'Compagnon santé';

  @override
  String get companionSubtitle => 'Explications en langage simple';

  @override
  String get companionHint =>
      'Posez une question sur une visite, un médicament ou une analyse';

  @override
  String get ask => 'Demander';

  @override
  String get profilePhone => 'Téléphone';

  @override
  String get profileBirthDate => 'Date de naissance';

  @override
  String get profileSex => 'Sexe';

  @override
  String get profileCity => 'Ville';

  @override
  String get profileBloodGroup => 'Groupe sanguin';

  @override
  String get profileAllergies => 'Allergies';

  @override
  String get profileConditions => 'Pathologies';

  @override
  String get profileEmergencyContact => 'Contact d’urgence';

  @override
  String get profileEmergencyPhone => 'Téléphone d’urgence';

  @override
  String get noneListed => 'Aucune mention';

  @override
  String get notSet => 'Non renseigné';

  @override
  String get client => 'Client';

  @override
  String clientSubtitle(String platform) {
    return 'Portefeuille patient $platform, synchronisé via l’API Samba partagée.';
  }

  @override
  String get platformWeb => 'Web';

  @override
  String get platformMobile => 'Mobile';

  @override
  String get privacy => 'Confidentialité';

  @override
  String get privacySubtitle =>
      'Architecture compatible RGPD, données hors chaîne, empreintes d’intégrité.';

  @override
  String get apiConnected => 'API connectée';

  @override
  String get apiUnreachable => 'API injoignable';

  @override
  String get retryConnection => 'Réessayer la connexion';

  @override
  String get editApiUrl => 'Modifier l’URL de l’API';

  @override
  String get buildInfo =>
      'Build v0.2.0. Mobile et web partagent un backend Railway.';

  @override
  String get signOut => 'Se déconnecter';

  @override
  String get connectMobileWeb => 'Relier mobile et web';

  @override
  String get connectMobileWebHint =>
      'Le téléphone et le navigateur doivent utiliser la même URL Railway. Exemple : https://ehealth-production-4d58.up.railway.app';

  @override
  String get apiBaseUrl => 'URL de base de l’API';

  @override
  String get useThisSite => 'Utiliser ce site';

  @override
  String get railwayLive => 'Railway en ligne';

  @override
  String get saveAndSync => 'Enregistrer et synchroniser';

  @override
  String apiSetTo(String url) {
    return 'API définie sur $url';
  }

  @override
  String get languagePreference => 'Langue de l’application';

  @override
  String get languagePreferenceHint =>
      'Choisissez l’anglais ou le français pour le portefeuille patient.';

  @override
  String get onboardingContinue => 'Continuer';

  @override
  String get onboardingGetStarted => 'Commencer';

  @override
  String get onboardingSkip => 'Passer';

  @override
  String get splashLoading => 'Ouverture de votre portefeuille…';

  @override
  String get offlineBanner =>
      'Vous êtes hors ligne. Les changements se synchroniseront à la reconnexion.';

  @override
  String get navHome => 'Accueil';

  @override
  String get navVisits => 'Visites';

  @override
  String get navMeds => 'Médics';

  @override
  String get navMenu => 'Menu';

  @override
  String get careMenuTitle => 'Vos soins';

  @override
  String get careMenuSubtitle =>
      'Visites, médicaments, résultats, équipe de soins et recherche de soins au même endroit.';

  @override
  String get careHubsTitle => 'Vos espaces de soins';

  @override
  String careHubsReminders(int count) {
    return 'Espaces de soins · $count rappel(s)';
  }

  @override
  String get hubVisits => 'Visites';

  @override
  String get hubMeds => 'Médics';

  @override
  String get hubResults => 'Résultats';

  @override
  String get hubCareTeam => 'Équipe';

  @override
  String get hubFindCare => 'Trouver';

  @override
  String get hubBilling => 'Paiements';

  @override
  String get menuVisitsTitle => 'Visites et agenda';

  @override
  String get menuVisitsSubtitle => 'Rendez-vous à venir et visites passées';

  @override
  String get menuMedsTitle => 'Médicaments';

  @override
  String get menuMedsSubtitle =>
      'Traitements actifs et demandes de renouvellement';

  @override
  String get menuResultsTitle => 'Résultats d’examens';

  @override
  String get menuResultsSubtitle => 'Analyses et rapports au même endroit';

  @override
  String get menuCareTeamTitle => 'Équipe de soins';

  @override
  String get menuCareTeamSubtitle => 'Médecins liés à votre portefeuille';

  @override
  String get menuFindCareTitle => 'Trouver des soins';

  @override
  String get menuFindCareSubtitle =>
      'Cliniques, urgences, pharmacie et laboratoires';

  @override
  String get menuBillingTitle => 'Facturation et paiements';

  @override
  String get menuBillingSubtitle => 'Relevés, soldes et paiement d’une facture';

  @override
  String get menuShareTitle => 'Partager l’accès';

  @override
  String get menuShareSubtitle =>
      'Codes de consentement pour clinique, pharmacie et labo';

  @override
  String get menuCompanionTitle => 'Compagnon santé';

  @override
  String get menuCompanionSubtitle =>
      'Explications de votre dossier en langage simple';

  @override
  String get menuProfileTitle => 'Profil';

  @override
  String get menuProfileSubtitle => 'Identité, langue et confidentialité';

  @override
  String get sectionYourCare => 'Vos soins';

  @override
  String get sectionReminders => 'Rappels';

  @override
  String get sectionLatestVisit => 'Dernière visite';

  @override
  String get sectionQuickActions => 'Actions rapides';
}
