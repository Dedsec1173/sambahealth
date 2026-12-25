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
  String get healthSummaryHint =>
      'Le groupe sanguin, la taille et le poids doivent être badgés par un médecin.';

  @override
  String bloodGroupChip(String type) {
    return 'Groupe $type';
  }

  @override
  String heightChip(String value) {
    return 'Taille $value';
  }

  @override
  String weightChip(String value) {
    return 'Poids $value';
  }

  @override
  String certifiedByDoctor(String name) {
    return 'Certifié par $name';
  }

  @override
  String certifiedByDoctorFacility(String name, String facility) {
    return 'Certifié par $name · $facility';
  }

  @override
  String get awaitingDoctorCertification =>
      'En attente de certification médicale';

  @override
  String get profileHeight => 'Taille';

  @override
  String get profileWeight => 'Poids';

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
  String get medicines => 'Médication';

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
  String get bookVisitNegotiateHint =>
      'Choisissez un créneau libre ou proposez une autre heure, puis continuez dans Messages.';

  @override
  String get selectDoctorForSlots =>
      'Sélectionnez un médecin pour voir les créneaux.';

  @override
  String noOpenSlotsForDoctor(String name) {
    return 'Aucun créneau libre ce jour pour $name. Proposez une autre heure ou changez de jour.';
  }

  @override
  String get pickOpenSlot =>
      'Choisissez un créneau libre ou proposez une autre heure.';

  @override
  String get proposeAnotherTime => 'Proposer une autre heure';

  @override
  String selectedPreferredTime(String when) {
    return 'Horaire proposé · $when';
  }

  @override
  String get openSlotsLabel => 'Créneaux libres';

  @override
  String get proposeTimeCta => 'Proposer l’horaire et ouvrir le chat';

  @override
  String get sendingProposal => 'Envoi…';

  @override
  String preferredTimeSent(String name) {
    return 'Horaire proposé à $name. Continuez dans Messages.';
  }

  @override
  String get back => 'Retour';

  @override
  String get errorBannerHint =>
      'Vérifiez les détails ci-dessous, puis réessayez.';

  @override
  String get recordsTitle => 'Dossier de santé';

  @override
  String get recordsSubtitle => 'Consultations, médication, analyses et plus';

  @override
  String get filterAll => 'Tout';

  @override
  String get filterVisits => 'Consultations';

  @override
  String get filterMedicines => 'Médication';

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
  String get messageDoctor => 'Message';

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
  String get signOutTitle => 'Se déconnecter ?';

  @override
  String get signOutBody =>
      'Fermer cette session uniquement, ou vous déconnecter de tous les appareils qui utilisent votre compte ?';

  @override
  String get signOutThisDevice => 'Cet appareil uniquement';

  @override
  String get signOutEverywhere => 'Tous les appareils';

  @override
  String get signOutCancel => 'Annuler';

  @override
  String get connectMobileWeb => 'Relier mobile et web';

  @override
  String get connectMobileWebHint =>
      'Le téléphone et le navigateur doivent utiliser la même URL serveur. Elle doit commencer par https://.';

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
  String get navMeds => 'Médication';

  @override
  String get navMenu => 'Menu';

  @override
  String get careMenuTitle => 'Vos soins';

  @override
  String get careMenuSubtitle =>
      'Visites, médication, résultats, équipe de soins et recherche de soins au même endroit.';

  @override
  String get careHubsTitle => 'Vos espaces de soins';

  @override
  String careHubsReminders(int count) {
    return 'Espaces de soins · $count rappel(s)';
  }

  @override
  String get hubVisits => 'Visites';

  @override
  String get hubMeds => 'Médication';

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
  String get menuMedsTitle => 'Médication';

  @override
  String get menuMedsSubtitle =>
      'Médication active et demandes de renouvellement';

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

  @override
  String get hubVisitsSubtitle => 'Agenda et comptes rendus de visites';

  @override
  String get upcomingAppointment => 'Prochain rendez-vous';

  @override
  String get noVisitScheduled => 'Aucune visite planifiée pour le moment.';

  @override
  String get scheduleAVisit => 'Planifier une visite';

  @override
  String get bookAnotherVisit => 'Réserver une autre visite';

  @override
  String get pastVisits => 'Visites passées';

  @override
  String get pastVisitsEmpty =>
      'Les notes de visite de vos cliniciens apparaîtront ici.';

  @override
  String get hubMedsSubtitle =>
      'Voir la médication et demander un renouvellement';

  @override
  String get refillRequests => 'Demandes de renouvellement';

  @override
  String get activeMedicines => 'Médication active';

  @override
  String get medsEmpty =>
      'Les ordonnances de votre équipe de soins apparaîtront ici.';

  @override
  String get details => 'Détails';

  @override
  String get requestRefill => 'Demander un renouvellement';

  @override
  String refillRequestedFor(String name) {
    return 'Renouvellement demandé pour $name. La pharmacie va l’examiner.';
  }

  @override
  String get hubResultsSubtitle =>
      'Rapports de laboratoire de votre réseau de soins';

  @override
  String get resultsEmpty =>
      'Aucun résultat pour le moment. Lorsqu’un laboratoire publie un résultat avec votre consentement, il s’affiche ici.';

  @override
  String get resultsOrdersTitle => 'Analyses prescrites';

  @override
  String get resultsOrdersSubtitle =>
      'Ouvrez une analyse pour voir qui l’a prescrite et pourquoi ; le résultat apparaît ci-dessous dès que le laboratoire le publie.';

  @override
  String get labOrderPending => 'En attente du prélèvement';

  @override
  String get labOrderCompleted => 'Terminée';

  @override
  String get labOrderCancelled => 'Annulée';

  @override
  String get labOrderUrgent => 'Urgent';

  @override
  String get labOrderOrderedBy => 'Prescrite par';

  @override
  String get hubCareTeamSubtitle =>
      'Cliniciens liés par consentement ou réservation';

  @override
  String get noCareTeamYet =>
      'Aucun membre de l’équipe de soins pour le moment.';

  @override
  String get noCareTeamHint =>
      'Partagez un code de consentement avec votre médecin, ou réservez depuis Trouver des soins.';

  @override
  String get bookVisitShort => 'Réserver';

  @override
  String relationshipLabel(String value) {
    return 'Lien : $value';
  }

  @override
  String get hubFindCareSubtitle => 'Lieux et médecins de votre réseau Samba';

  @override
  String get searchCareHint => 'Rechercher spécialité, lieu ou médecin';

  @override
  String get kindAll => 'Tous';

  @override
  String get kindClinics => 'Cliniques';

  @override
  String get kindUrgent => 'Urgences';

  @override
  String get kindHospitals => 'Hôpitaux';

  @override
  String get kindPharmacy => 'Pharmacie';

  @override
  String get kindLabs => 'Labos';

  @override
  String get locationsLabel => 'Lieux';

  @override
  String get doctorsLabel => 'Médecins';

  @override
  String get noLocationsMatch => 'Aucun lieu ne correspond à cette recherche.';

  @override
  String walkInWait(int minutes) {
    return 'Sans RDV · ~$minutes min';
  }

  @override
  String get byAppointment => 'Sur rendez-vous';

  @override
  String get bookWithDoctor => 'Réserver avec un médecin';

  @override
  String get hubBillingSubtitle => 'Relevés, soldes et paiements sécurisés';

  @override
  String get payABill => 'Payer une facture';

  @override
  String get payThisAccount => 'Payer ce compte';

  @override
  String get payMethodCard => 'Carte';

  @override
  String get payMethodMobileMoney => 'Mobile money';

  @override
  String get payMethodCash => 'Espèces au guichet';

  @override
  String get specialtyInternalMedicine => 'Médecine interne';

  @override
  String get specialtyPharmacy => 'Pharmacie';

  @override
  String get specialtyClinicalLaboratory => 'Laboratoire clinique';

  @override
  String get specialtyOperations => 'Opérations';

  @override
  String get specialtyPrimaryCare => 'Soins primaires';

  @override
  String get specialtyCommunityPharmacy => 'Pharmacie communautaire';

  @override
  String get specialtyUrgentCare => 'Urgences';

  @override
  String get specialtyHospital => 'Hôpital';

  @override
  String get specialtyCardiology => 'Cardiologie';

  @override
  String get specialtyGeneralPractice => 'Médecine générale';

  @override
  String get specialtyFamilyMedicine => 'Médecine de famille';

  @override
  String get specialtyPediatrics => 'Pédiatrie';

  @override
  String get specialtyObstetricsGynecology => 'Gynécologie-obstétrique';

  @override
  String get specialtyEmergencyMedicine => 'Médecine d\'urgence';

  @override
  String get specialtyOther => 'Autre';

  @override
  String get verifyAccountTitle => 'Vérifiez votre compte';

  @override
  String get verifyAccountSubtitle =>
      'Confirmez votre téléphone et votre email pour ne jamais perdre l\'accès à votre portefeuille et recevoir les alertes de soins.';

  @override
  String get verifyPhoneLabel => 'Téléphone';

  @override
  String get verifyEmailLabel => 'Email';

  @override
  String get verifyStatusVerified => 'Vérifié';

  @override
  String get verifyStatusUnverified => 'Non vérifié';

  @override
  String get verifyAction => 'Vérifier';

  @override
  String get verifyAddEmailHint =>
      'Ajoutez un email à votre profil pour le vérifier.';

  @override
  String get verifySendCode => 'Envoyer le code';

  @override
  String get verifySendingCode => 'Envoi du code…';

  @override
  String verifyCodeSentTo(String dest) {
    return 'Code envoyé à $dest';
  }

  @override
  String get verifyCodeLabel => 'Code à 6 chiffres';

  @override
  String get verifyConfirmCode => 'Confirmer le code';

  @override
  String get verifyConfirming => 'Vérification…';

  @override
  String get verifyResend => 'Renvoyer le code';

  @override
  String verifyResendIn(int seconds) {
    return 'Renvoyer dans ${seconds}s';
  }

  @override
  String get verifySuccessPhone => 'Votre numéro de téléphone est vérifié.';

  @override
  String get verifySuccessEmail => 'Votre email est vérifié.';

  @override
  String get verifyRequiredNote =>
      'La vérification est obligatoire avant de vous connecter.';

  @override
  String get loginVerifyRequired =>
      'Vérifiez votre téléphone ou votre e-mail avant de vous connecter. Utilisez Envoyer un code à 6 chiffres pour vous connecter et vérifier.';

  @override
  String get consultationNote => 'Note de consultation';

  @override
  String get appointmentQueuedOffline =>
      'Demande de rendez-vous mise en attente. Elle sera envoyée dès que le service sera disponible.';

  @override
  String get verifyBannerTitle => 'Vérifiez votre compte';

  @override
  String get verifyBannerBody =>
      'Ajoutez un téléphone ou un email vérifié pour sécuriser votre portefeuille et vos codes de récupération.';

  @override
  String get verifyErrorEnterCode => 'Saisissez le code à 6 chiffres reçu.';

  @override
  String get verifyCancel => 'Annuler';

  @override
  String get privacyPolicyTitle => 'Politique de confidentialité';

  @override
  String get privacyPolicyIntro =>
      'Samba Health est un portefeuille de santé dont vous êtes propriétaire. Cette page explique quelles données nous conservons, qui peut les voir et le contrôle que vous gardez sur elles.';

  @override
  String get privacyUpdated => 'Dernière mise à jour : 7 novembre 2026';

  @override
  String get privacyWhoTitle => 'Qui nous sommes';

  @override
  String get privacyWhoBody =>
      'Samba Health exploite le portefeuille patient et le portail clinique utilisés par les cliniques, pharmacies et laboratoires partenaires au Cameroun. Vous êtes propriétaire de votre dossier de santé. La clinique qui a rédigé un compte rendu reste responsable de son exactitude clinique.';

  @override
  String get privacyCollectTitle => 'Ce que nous collectons';

  @override
  String get privacyCollectBody =>
      'Nous conservons les informations que vous nous donnez (nom, téléphone, email, date de naissance, ville, groupe sanguin, allergies, pathologies et contact d\'urgence), les comptes rendus rédigés par votre équipe soignante (consultations, ordonnances, résultats de laboratoire et rendez-vous), vos consentements et votre journal d\'accès, ainsi que vos messages avec les soignants et l\'assistant. Les journaux du serveur conservent des données techniques limitées, comme l\'heure de la requête et les détails d\'erreur, à des fins de sécurité.';

  @override
  String get privacyWhyTitle => 'Pourquoi nous les utilisons';

  @override
  String get privacyWhyBody =>
      'Nous utilisons ces données uniquement pour faire fonctionner votre portefeuille, partager votre dossier avec un soignant que vous avez autorisé, envoyer des codes de connexion et des rappels de soins, tenir une piste d\'audit et respecter nos obligations légales et de sécurité. Nous ne vendons pas les données de santé et ne les utilisons pas pour la publicité.';

  @override
  String get privacyWhoSeesTitle => 'Qui peut voir votre dossier';

  @override
  String get privacyWhoSeesBody =>
      'Un soignant ne peut ouvrir votre dossier que tant que votre consentement est actif, limité à son rôle et non expiré. Une pharmacie voit les ordonnances, un laboratoire voit les résultats qu\'il est autorisé à publier. La révocation d\'un consentement ferme l\'accès immédiatement ; le soignant ne conserve que la ligne d\'audit attestant que l\'accès a existé. Nos opérateurs peuvent voir les consentements, le journal d\'accès et le registre d\'intégrité, mais pas le contenu clinique sauf si cela est nécessaire pour corriger une panne.';

  @override
  String get privacyAiTitle => 'L\'assistant IA';

  @override
  String get privacyAiBody =>
      'Lorsque vous posez une question à l\'assistant, les parties pertinentes de votre propre dossier sont envoyées au fournisseur d\'IA configuré pour Samba Health afin que le modèle puisse rédiger une réponse. Le modèle doit expliquer, sans diagnostiquer, et répondre dans votre langue. Nous n\'autorisons pas le fournisseur à entraîner ses modèles sur vos données. Si aucun fournisseur n\'est configuré, l\'assistant indique qu\'il est indisponible plutôt que d\'inventer une réponse. Vous pouvez utiliser le reste du portefeuille sans l\'assistant.';

  @override
  String get privacyStoreTitle => 'Où les données sont stockées';

  @override
  String get privacyStoreBody =>
      'Les dossiers de santé sont stockés dans MongoDB Atlas avec chiffrement au repos et en transit. Votre appareil conserve une copie hors ligne de votre portefeuille pour que vous puissiez le consulter sans réseau ; cette copie reste sur votre appareil et est effacée lorsque vous vous déconnectez. Chaque événement écrit porte également une empreinte d\'intégrité qui permet de détecter toute falsification.';

  @override
  String get privacyRetentionTitle => 'Durée de conservation';

  @override
  String get privacyRetentionBody =>
      'Nous conservons votre portefeuille aussi longtemps que votre compte existe. Les consentements et les journaux d\'accès sont conservés pendant la durée nécessaire pour prouver qui a vu quoi. Lorsque vous demandez la suppression de votre compte, nous supprimons votre dossier de santé ; les lignes d\'audit que la loi nous oblige à conserver sont gardées sans contenu clinique.';

  @override
  String get privacyRightsTitle => 'Vos droits';

  @override
  String get privacyRightsBody =>
      'Vous pouvez consulter et exporter votre portefeuille, supprimer votre compte, corriger vos informations et retirer tout consentement depuis Vos données dans votre profil. Pour une copie de votre journal d\'accès ou de l\'aide, écrivez au contact ci-dessous ; nous répondons sous 30 jours. Vous pouvez également adresser une réclamation à l\'autorité de protection des données de votre pays.';

  @override
  String get privacySecurityTitle => 'Sécurité';

  @override
  String get privacySecurityBody =>
      'La connexion utilise un code PIN à 6 chiffres stocké sous forme de hachage à sens unique, les sessions utilisent des jetons porteurs et le trafic est protégé par TLS. Chaque lecture et écriture d\'un soignant est inscrite dans votre piste d\'audit. Aucun système n\'est parfait : si vous soupçonnez un accès non autorisé, révoquez les consentements actifs dans l\'application et contactez-nous immédiatement.';

  @override
  String get privacyMessagesTitle => 'SMS et email';

  @override
  String get privacyMessagesBody =>
      'Nous utilisons votre numéro de téléphone et votre email pour envoyer les codes de connexion et de vérification et, lorsqu\'un consentement arrive à expiration, un rappel de renouvellement. L\'envoi est assuré par des prestataires SMS et email agissant sur nos instructions ; ils ne reçoivent que le destinataire et le message nécessaire à cet envoi.';

  @override
  String get privacyChildrenTitle => 'Enfants';

  @override
  String get privacyChildrenBody =>
      'Une personne de moins de 18 ans doit utiliser Samba Health avec un parent ou un tuteur, qui donne son consentement en son nom. Contactez-nous si le dossier d\'un enfant a été créé sans ce consentement.';

  @override
  String get privacyChangesTitle => 'Modifications de cette politique';

  @override
  String get privacyChangesBody =>
      'Si cette politique change d\'une manière qui affecte vos droits, nous afficherons un avis dans l\'application avant l\'entrée en vigueur du changement. La date en haut indique toujours la version en vigueur.';

  @override
  String get privacyContactTitle => 'Nous contacter';

  @override
  String get privacyContactBody =>
      'Questions, demandes ou suspicion de violation : privacy@samba.health. Vous pouvez aussi vous adresser à la clinique qui détient votre relation de soins.';

  @override
  String get privacyClose => 'Retour au profil';

  @override
  String get dataRightsTitle => 'Vos données';

  @override
  String get dataRightsSubtitle =>
      'Téléchargez une copie ou fermez votre compte';

  @override
  String get dataRightsIntro =>
      'Vous pouvez télécharger tout ce que Samba Health conserve à votre sujet ou supprimer votre compte. La suppression efface votre dossier de santé ; les lignes d\'audit sans contenu clinique peuvent être conservées lorsque la loi l\'exige.';

  @override
  String get dataExportTitle => 'Télécharger votre dossier';

  @override
  String get dataExportBody =>
      'Le fichier JSON est complet. La version texte est plus facile à ouvrir sur un téléphone.';

  @override
  String get dataExportJson => 'Télécharger le JSON';

  @override
  String get dataExportText => 'Télécharger le texte lisible';

  @override
  String get dataExportCopyHint =>
      'Sur le web, un fichier est téléchargé. Sur mobile, l\'export est copié dans le presse-papiers pour que vous puissiez le coller dans Notes ou un email.';

  @override
  String get dataExportSaved => 'Votre export a été téléchargé.';

  @override
  String get dataExportCopied =>
      'Votre export a été copié dans le presse-papiers. Collez-le dans un fichier ou un email pour le conserver.';

  @override
  String get dataDeleteTitle => 'Supprimer votre compte';

  @override
  String get dataDeleteBody =>
      'Cette action supprime définitivement votre dossier de santé, vos messages, rendez-vous, ordonnances, résultats d\'analyses, orientations, liens de soins, données de facturation et jetons d\'accès. Vous serez déconnecté. Cette action est irréversible.';

  @override
  String get dataDeleteHold =>
      'Si votre compte fait l\'objet d\'une retenue légale, la suppression est bloquée jusqu\'à sa levée.';

  @override
  String get dataDeleteAction => 'Supprimer mon compte';

  @override
  String get dataDeleteConfirmLabel => 'Tapez DELETE pour confirmer';

  @override
  String get dataDeletePinLabel => 'Code PIN à 6 chiffres';

  @override
  String get dataDeleteConfirmError =>
      'Tapez exactement DELETE pour continuer.';

  @override
  String get dataDeletePinError => 'Saisissez votre code PIN à 6 chiffres.';

  @override
  String get dataDeleteCancel => 'Annuler';

  @override
  String get dataDeleteConfirmButton => 'Supprimer le compte';

  @override
  String get dataDeleteSuccess => 'Votre compte a été supprimé.';

  @override
  String get dataWorking => 'Traitement…';

  @override
  String get genericRequestFailed =>
      'Une erreur est survenue lors de cette demande. Veuillez réessayer.';

  @override
  String get cancel => 'Annuler';

  @override
  String get consentGrantAccess => 'Accorder l\'accès';

  @override
  String get consentShareWithDoctor => 'Partager avec un médecin';

  @override
  String get consentCardTitle => 'Consentements et codes de partage';

  @override
  String get consentCardBody =>
      'Accordez l\'accès à un médecin, un pharmacien ou un laboratoire. Chaque consentement crée un code de partage que vous pouvez montrer ou copier.';

  @override
  String consentPhoneOnFile(String phone) {
    return 'Votre téléphone enregistré : $phone';
  }

  @override
  String get consentQuickShare => 'Partage rapide avec un médecin';

  @override
  String get consentEmpty =>
      'Aucun consentement actif. Touchez Accorder l\'accès pour choisir un rôle, ou Partage rapide avec un médecin pour un code de clinique.';

  @override
  String get consentActive => 'Consentements actifs';

  @override
  String get consentAccessLog => 'Journal d\'accès';

  @override
  String get consentLogEmpty =>
      'Les accès apparaîtront ici lorsqu\'un soignant utilisera votre code.';

  @override
  String get consentStatusActive => 'Actif';

  @override
  String get consentStatusExpired => 'Expiré';

  @override
  String get consentStatusRevoked => 'Révoqué';

  @override
  String consentValidUntil(String date) {
    return 'Valable jusqu\'au $date';
  }

  @override
  String get consentShareCodeLabel => 'CODE DE PARTAGE';

  @override
  String get consentShowCode => 'Afficher le QR / code de partage';

  @override
  String get consentCopyCode => 'Copier le code de partage';

  @override
  String consentCopied(String code) {
    return 'Copié : $code';
  }

  @override
  String consentRevokeTitle(String name) {
    return 'Révoquer l\'accès de $name ?';
  }

  @override
  String consentRevokeBody(String name) {
    return '$name perdra immédiatement l\'accès à votre dossier de santé. Vous pourrez lui accorder de nouveau l\'accès plus tard.';
  }

  @override
  String get consentKeepAccess => 'Garder l\'accès';

  @override
  String get consentRevoke => 'Révoquer';

  @override
  String get consentRevokeAccess => 'Révoquer l\'accès';

  @override
  String get consentRenew => 'Renouveler pour 90 jours';

  @override
  String get consentQueued => 'En attente';

  @override
  String get consentGrantTitle => 'Accorder l\'accès';

  @override
  String get consentGrantIntro =>
      'Choisissez qui peut ouvrir votre portefeuille, pour combien de temps et pour quel périmètre.';

  @override
  String get consentProviderName => 'Nom du prestataire';

  @override
  String get consentRole => 'Rôle';

  @override
  String get consentDuration => 'Durée';

  @override
  String consentDays(int count) {
    return '$count jours';
  }

  @override
  String get consentScope => 'Périmètre';

  @override
  String get consentCreating => 'Création du consentement…';

  @override
  String get consentGenerate => 'Générer le code d\'accès';

  @override
  String get roleDoctor => 'Médecin';

  @override
  String get rolePharmacist => 'Pharmacien';

  @override
  String get roleLaboratory => 'Laboratoire';

  @override
  String get roleProvider => 'Prestataire';

  @override
  String get shareTitleDoctor => 'Partagez ceci avec votre médecin';

  @override
  String get shareTitlePharmacist => 'Partagez ceci avec votre pharmacien';

  @override
  String get shareTitleLaboratory => 'Partagez ceci avec le laboratoire';

  @override
  String get shareTitleProvider => 'Partagez ceci avec votre prestataire';

  @override
  String shareAccessLine(String role, String name) {
    return 'Accès $role · $name';
  }

  @override
  String sharePhone(String phone) {
    return 'Téléphone : $phone';
  }

  @override
  String get shareHintDoctor =>
      'Votre médecin colle ce code dans le portail soignant pour lier votre portefeuille.';

  @override
  String get shareHintPharmacist =>
      'Votre pharmacien colle ce code pour ouvrir votre ordonnance.';

  @override
  String get shareHintLaboratory =>
      'Le laboratoire colle ce code pour ouvrir votre demande d\'analyse.';

  @override
  String get shareHintProvider =>
      'Votre prestataire colle ce code pour ouvrir l\'accès que vous avez accordé.';

  @override
  String get shareDone => 'Terminé';

  @override
  String get profileEditTitle => 'Modifier le profil';

  @override
  String get profileEditSubtitle =>
      'Mettez à jour votre nom, vos informations et votre photo.';

  @override
  String get profileChangePhoto => 'Changer la photo';

  @override
  String get profileRemovePhoto => 'Supprimer la photo';

  @override
  String get profilePhotoTooLarge => 'Choisissez une photo de moins de 900 Ko.';

  @override
  String get profileFullName => 'Nom complet';

  @override
  String get profilePhoneLocked =>
      'Le téléphone sert d\'identifiant de connexion et ne peut pas être modifié ici.';

  @override
  String get profileSelectBirthDate => 'Choisir la date de naissance';

  @override
  String get profileUsername => 'Nom d\'utilisateur';

  @override
  String get profileEmail => 'E-mail';

  @override
  String get profileKnownAllergies => 'Allergies connues';

  @override
  String get profileAllergiesHint => 'Pénicilline, arachides';

  @override
  String get profileChronicConditions => 'Maladies chroniques';

  @override
  String get profileConditionsHint => 'Hypertension';

  @override
  String get profileEmergencyContactName => 'Nom du contact d\'urgence';

  @override
  String get profileSave => 'Enregistrer le profil';

  @override
  String get profileSaving => 'Enregistrement…';

  @override
  String get profileSaved => 'Profil enregistré.';

  @override
  String get profileSavedOffline =>
      'Profil enregistré hors ligne. Il se synchronisera dès que l\'API sera joignable.';

  @override
  String get profileEnterFullName => 'Saisissez votre nom complet.';

  @override
  String get profileEnterCity => 'Saisissez votre ville.';

  @override
  String get profileSelectBirthDateError =>
      'Choisissez votre date de naissance.';

  @override
  String get profileEmergencyPhoneLogin =>
      'Téléphone d\'urgence (codes de connexion)';

  @override
  String get profileNotSet => 'Non renseigné';

  @override
  String get connectTitle => 'Connecter mobile et web';

  @override
  String get connectBody =>
      'Le téléphone et le navigateur doivent utiliser la même URL de serveur. Elle doit commencer par https://.';

  @override
  String get connectApiBase => 'URL de base de l\'API';

  @override
  String get connectUseSite => 'Utiliser ce site';

  @override
  String get connectProduction => 'Production';

  @override
  String get connectSaveSync => 'Enregistrer et synchroniser';

  @override
  String get connectHttpsOnly =>
      'Seules les URL HTTPS sont autorisées pour des raisons de sécurité.';

  @override
  String connectApiSet(String url) {
    return 'API définie sur $url';
  }

  @override
  String get loginIdentifierLabel => 'Nom d\'utilisateur ou e-mail';

  @override
  String get loginIdentifierHint =>
      'nom d\'utilisateur, e-mail, téléphone ou Samba ID';

  @override
  String get loginSubtitle =>
      'Connectez-vous avec votre nom d\'utilisateur ou e-mail. Nous envoyons un code à 6 chiffres à votre numéro d\'urgence, ou vous pouvez utiliser votre PIN.';

  @override
  String get loginErrorIdentifier =>
      'Saisissez votre nom d\'utilisateur, e-mail, téléphone ou Samba ID.';

  @override
  String get loginErrorCode => 'Saisissez le code à 6 chiffres.';

  @override
  String get loginErrorPin => 'Saisissez votre PIN à 6 chiffres.';

  @override
  String get loginErrorNewPin => 'Choisissez un nouveau PIN à 6 chiffres.';

  @override
  String get loginErrorPinMismatch => 'Les PIN ne correspondent pas.';

  @override
  String get loginErrorNewPinHint =>
      'Choisissez un nouveau PIN à 6 chiffres. Les codes expirent au bout de 10 minutes et autorisent 5 tentatives.';

  @override
  String get loginResetTitle => 'Réinitialiser votre PIN';

  @override
  String get loginOtpTitle => 'Saisir le code de vérification';

  @override
  String get loginOtpSubtitle => 'Saisissez le code à 6 chiffres.';

  @override
  String loginCodeSent(String dest) {
    return 'Nous avons envoyé un code à 6 chiffres à $dest. Les codes expirent au bout de 10 minutes et autorisent 5 tentatives.';
  }

  @override
  String loginCodeSentEmergency(String dest) {
    return 'Nous avons envoyé un code à 6 chiffres à votre numéro d\'urgence ($dest). Les codes expirent au bout de 10 minutes et autorisent 5 tentatives.';
  }

  @override
  String loginCodeSentDev(String dest, String code) {
    return 'Code envoyé à $dest. Code de développement : $code';
  }

  @override
  String loginCodeSentEmergencyDev(String dest, String code) {
    return 'Code envoyé au numéro d\'urgence $dest. Code de développement : $code';
  }

  @override
  String get loginPinTitle => 'Saisir votre PIN';

  @override
  String loginPinSubtitle(String identifier) {
    return 'Utilisez le PIN à 6 chiffres de $identifier.';
  }

  @override
  String get loginNewPinTitle => 'Choisir un nouveau PIN';

  @override
  String get loginNewPinSubtitle =>
      'Définissez un nouveau PIN à 6 chiffres après avoir vérifié votre identité. Cela vous connecte.';

  @override
  String get loginSendCode => 'Envoyer le code à 6 chiffres';

  @override
  String get loginSending => 'Envoi…';

  @override
  String get loginUsePin => 'Utiliser le PIN à la place';

  @override
  String get loginForgotPin => 'Mot de passe oublié ?';

  @override
  String get loginSendCodeButton => 'Se connecter';

  @override
  String get loginVerifyContinue => 'Vérifier et continuer';

  @override
  String get loginChecking => 'Vérification…';

  @override
  String get loginResend => 'Renvoyer le code';

  @override
  String get loginBack => 'Retour';

  @override
  String get loginPinLabel => 'PIN à 6 chiffres';

  @override
  String get loginSignInWithPin => 'Se connecter avec le PIN';

  @override
  String get loginSigningIn => 'Connexion…';

  @override
  String get loginSendVerificationCode => 'Envoyer le code de vérification';

  @override
  String get loginBackToCode => 'Retour à la connexion par code';

  @override
  String get loginNewPinLabel => 'Nouveau PIN à 6 chiffres';

  @override
  String get loginConfirmNewPinLabel => 'Confirmer le nouveau PIN';

  @override
  String get loginSaving => 'Enregistrement…';

  @override
  String get loginSavePin => 'Enregistrer le PIN et se connecter';

  @override
  String get loginCreateWallet => 'Créer un nouveau portefeuille';

  @override
  String get noAppointmentScheduled => 'Aucun rendez-vous planifié';

  @override
  String get appointmentDeclined => 'Refusé';

  @override
  String declineReasonLine(String reason) {
    return 'Motif : $reason';
  }

  @override
  String get negotiatingAvailability => 'Horaire en négociation';

  @override
  String get preferredTimeAwaiting =>
      'Horaire préféré en attente d\'accord dans Messages';

  @override
  String get waitingForDoctor => 'En attente de validation par le médecin';

  @override
  String get continueInMessages => 'Continuer dans Messages';

  @override
  String get continueNegotiating => 'Continuer la négociation dans Messages';

  @override
  String get recordKindVisit => 'Visite';

  @override
  String get recordKindMedication => 'Médicament';

  @override
  String get recordKindLab => 'Laboratoire';

  @override
  String get recordKindRadiology => 'Radiologie';

  @override
  String get recordKindVaccine => 'Vaccin';

  @override
  String offlinePending(int count) {
    return 'Hors ligne. $count action(s) en attente de synchronisation.';
  }

  @override
  String get offlineLocal =>
      'Hors ligne. Les dossiers restent sur cet appareil.';

  @override
  String liveSyncing(int count) {
    return 'Connecté à Samba Health. Synchronisation de $count action(s).';
  }

  @override
  String get liveRefresh => 'Connecté à Samba Health. Tirez pour actualiser.';

  @override
  String apiPending(int count) {
    return 'API injoignable. $count action(s) conservée(s) sur cet appareil.';
  }

  @override
  String get apiCached => 'API injoignable. Affichage du dossier en cache.';
}
