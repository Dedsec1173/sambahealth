// ignore: unused_import
import 'package:intl/intl.dart' as intl;
import 'app_localizations.dart';

// ignore_for_file: type=lint

/// The translations for English (`en`).
class AppLocalizationsEn extends AppLocalizations {
  AppLocalizationsEn([String locale = 'en']) : super(locale);

  @override
  String get appTitle => 'Samba Health';

  @override
  String get hospitalDigitalWallet => 'Hospital digital wallet';

  @override
  String get brandQuote => 'I am because we are.';

  @override
  String get navWallet => 'Wallet';

  @override
  String get navRecords => 'Records';

  @override
  String get navInbox => 'Inbox';

  @override
  String get navConsent => 'Consent';

  @override
  String get navProfile => 'Profile';

  @override
  String get welcomeBack => 'Welcome back';

  @override
  String welcomeBackNamed(String name) {
    return 'Welcome back, $name';
  }

  @override
  String get signInSubtitle =>
      'Sign in with your phone and PIN. Mobile and web share the same wallet.';

  @override
  String get phoneLabel => 'Phone';

  @override
  String get pinLabel => '6-digit PIN';

  @override
  String get signIn => 'Sign in';

  @override
  String get signingIn => 'Signing in…';

  @override
  String get createNewWallet => 'Create a new wallet';

  @override
  String get errorEnterPhone => 'Enter your phone number.';

  @override
  String get errorEnterPin => 'Enter your 6-digit PIN.';

  @override
  String get language => 'Language';

  @override
  String get languageEnglish => 'English';

  @override
  String get languageFrench => 'French';

  @override
  String get switchToFrench => 'Français';

  @override
  String get switchToEnglish => 'English';

  @override
  String get createWalletTitle => 'Create your wallet';

  @override
  String get createWalletSubtitle =>
      'Complete clinical profile for hospital use';

  @override
  String get createWalletIntro =>
      'Doctors need accurate identity and clinical basics before they can treat you safely.';

  @override
  String get identitySection => 'Identity';

  @override
  String get identityHint =>
      'Who you are, so clinics can match the right wallet.';

  @override
  String get fullNameLabel => 'Full name';

  @override
  String get dateOfBirthLabel => 'Date of birth';

  @override
  String get selectDateOfBirth => 'Select date of birth';

  @override
  String get sexLabel => 'Sex';

  @override
  String get sexFemale => 'Female';

  @override
  String get sexMale => 'Male';

  @override
  String get sexOther => 'Other';

  @override
  String get sexUnspecified => 'Prefer not to say';

  @override
  String get cityLabel => 'City';

  @override
  String get clinicalBasics => 'Clinical basics';

  @override
  String get clinicalBasicsHint =>
      'Shared with authorised clinicians after you grant access.';

  @override
  String get bloodGroupLabel => 'Blood group';

  @override
  String get allergiesLabel => 'Known allergies';

  @override
  String get allergiesHint => 'Penicillin, peanuts…';

  @override
  String get conditionsLabel => 'Chronic conditions';

  @override
  String get conditionsHint => 'Hypertension, asthma…';

  @override
  String get emergencySection => 'Emergency contact';

  @override
  String get emergencyNameLabel => 'Contact name';

  @override
  String get emergencyPhoneLabel => 'Contact phone';

  @override
  String get securitySection => 'Security';

  @override
  String get confirmPinLabel => 'Confirm PIN';

  @override
  String get acceptTerms => 'I accept the terms and conditions';

  @override
  String get readTerms => 'Read terms';

  @override
  String get createWalletCta => 'Create wallet';

  @override
  String get creatingWallet => 'Creating…';

  @override
  String get alreadyHaveWallet => 'Already have a wallet? Sign in';

  @override
  String get errorFullName => 'Enter your full name.';

  @override
  String get errorValidPhone => 'Enter a valid phone number.';

  @override
  String get errorSelectBirth => 'Select your date of birth.';

  @override
  String get errorEnterCity => 'Enter your city.';

  @override
  String get errorSelectBlood => 'Select your blood group.';

  @override
  String get errorChoosePin => 'Choose a 6-digit PIN.';

  @override
  String get errorPinMismatch => 'PIN codes do not match.';

  @override
  String get errorAcceptTerms => 'Accept the terms and conditions to continue.';

  @override
  String get dateOfBirthHelp => 'Date of birth';

  @override
  String get termsTitle => 'Terms and conditions';

  @override
  String get termsBody =>
      'Samba Health is a digital health wallet that stores your medical visits, prescriptions, laboratory results and vaccinations. The application helps you consult your record, manage access consents and receive explanations in plain language.';

  @override
  String get termsClose => 'I understand';

  @override
  String helloNamed(String name) {
    return 'Hello $name';
  }

  @override
  String get goOnline => 'Go online';

  @override
  String get goOffline => 'Go offline';

  @override
  String get healthSummary => 'Health summary';

  @override
  String get healthSummaryHint =>
      'Blood group, height and weight need a doctor badge.';

  @override
  String bloodGroupChip(String type) {
    return 'Group $type';
  }

  @override
  String heightChip(String value) {
    return 'Height $value';
  }

  @override
  String weightChip(String value) {
    return 'Weight $value';
  }

  @override
  String certifiedByDoctor(String name) {
    return 'Certified by $name';
  }

  @override
  String certifiedByDoctorFacility(String name, String facility) {
    return 'Certified by $name · $facility';
  }

  @override
  String get awaitingDoctorCertification => 'Awaiting doctor certification';

  @override
  String get profileHeight => 'Height';

  @override
  String get profileWeight => 'Weight';

  @override
  String get latestVisit => 'Latest visit';

  @override
  String get noVisitYet => 'No visit yet. A clinician note will appear here.';

  @override
  String get quickActions => 'Quick actions';

  @override
  String get shareCode => 'Share code';

  @override
  String get askCompanion => 'Ask companion';

  @override
  String get medicines => 'Medication';

  @override
  String get labs => 'Labs';

  @override
  String get todayLabel => 'TODAY';

  @override
  String get nextAppointment => 'Next appointment';

  @override
  String get noClinicianBooked => 'No clinician booked yet';

  @override
  String get bookVisitWithDoctor => 'Book a visit with your doctor';

  @override
  String get bookAppointment => 'Book appointment';

  @override
  String get changeAppointment => 'Change appointment';

  @override
  String todayDate(String date) {
    return 'Today · $date';
  }

  @override
  String get bookVisitTitle => 'Book a visit';

  @override
  String get bookVisitSubtitle => 'Search the public doctor directory';

  @override
  String get findDoctor => 'Find a doctor';

  @override
  String get findDoctorHint =>
      'Profiles registered on Samba Health are public to patients.';

  @override
  String get searchDoctorHint => 'Search name, specialty or facility';

  @override
  String get noDoctorsMatch =>
      'No doctors match that search yet. Ask a clinician to register on the doctors portal.';

  @override
  String get whenAndWhy => 'When and why';

  @override
  String get appointmentDay => 'Appointment day';

  @override
  String get appointmentTime => 'Appointment time';

  @override
  String get reasonForVisit => 'Reason for visit';

  @override
  String bookingWith(String name, String facility) {
    return 'Booking with $name at $facility';
  }

  @override
  String get confirmAppointment => 'Confirm appointment';

  @override
  String get booking => 'Booking…';

  @override
  String get selectDoctorFirst => 'Search and select a doctor first.';

  @override
  String get pickFutureTime => 'Pick a time in the future.';

  @override
  String visitBookedWith(String name) {
    return 'Visit booked with $name';
  }

  @override
  String get generalConsultation => 'General consultation';

  @override
  String get consultation => 'Consultation';

  @override
  String yearsExperience(int years) {
    return '$years yrs experience';
  }

  @override
  String get bookVisitNegotiateHint =>
      'Choose an open slot or propose another time, then continue in Messages.';

  @override
  String get selectDoctorForSlots => 'Select a doctor to see open slots.';

  @override
  String noOpenSlotsForDoctor(String name) {
    return 'No open slots on this day for $name. Propose another time or try another day.';
  }

  @override
  String get pickOpenSlot => 'Pick an open slot or propose another time.';

  @override
  String get proposeAnotherTime => 'Propose another time';

  @override
  String selectedPreferredTime(String when) {
    return 'Preferred time · $when';
  }

  @override
  String get openSlotsLabel => 'Open slots';

  @override
  String get proposeTimeCta => 'Propose time and open chat';

  @override
  String get sendingProposal => 'Sending…';

  @override
  String preferredTimeSent(String name) {
    return 'Preferred time sent to $name. Continue in Messages.';
  }

  @override
  String get back => 'Back';

  @override
  String get errorBannerHint => 'Check the details below, then try again.';

  @override
  String get recordsTitle => 'Health records';

  @override
  String get recordsSubtitle => 'Visits, medication, labs and more';

  @override
  String get filterAll => 'All';

  @override
  String get filterVisits => 'Visits';

  @override
  String get filterMedicines => 'Medication';

  @override
  String get filterLabs => 'Labs';

  @override
  String get filterVaccines => 'Vaccines';

  @override
  String get noRecords => 'No records in this filter yet.';

  @override
  String get recordDetail => 'Record detail';

  @override
  String get integrity => 'Integrity';

  @override
  String get facility => 'Facility';

  @override
  String get clinician => 'Clinician';

  @override
  String get summary => 'Summary';

  @override
  String get inboxTitle => 'Inbox';

  @override
  String get inboxSubtitle => 'Messages with your clinicians';

  @override
  String get noThreads => 'No conversations yet. Message a doctor to start.';

  @override
  String get messageDoctor => 'Message';

  @override
  String get newMessageTitle => 'New message';

  @override
  String get chooseDoctor => 'Choose a doctor';

  @override
  String get messageBody => 'Your message';

  @override
  String get send => 'Send';

  @override
  String get sending => 'Sending…';

  @override
  String get typeMessage => 'Type a message';

  @override
  String unreadCount(int count) {
    return '$count unread';
  }

  @override
  String get consentTitle => 'Consent';

  @override
  String get consentSubtitle => 'Control who can open your wallet';

  @override
  String get activeGrants => 'Active grants';

  @override
  String get noGrants =>
      'No active shares. Create a share code for your doctor.';

  @override
  String get createShareCode => 'Create share code';

  @override
  String get revoke => 'Revoke';

  @override
  String get shareCodeTitle => 'Share with a doctor';

  @override
  String get shareCodeHint =>
      'Show this code to your clinician. It expires after use or time.';

  @override
  String get copyCode => 'Copy code';

  @override
  String get codeCopied => 'Share code copied';

  @override
  String get close => 'Close';

  @override
  String get companionTitle => 'Health companion';

  @override
  String get companionSubtitle => 'Plain-language explanations';

  @override
  String get companionHint => 'Ask about a visit, medicine or lab result';

  @override
  String get ask => 'Ask';

  @override
  String get profilePhone => 'Phone';

  @override
  String get profileBirthDate => 'Birth date';

  @override
  String get profileSex => 'Sex';

  @override
  String get profileCity => 'City';

  @override
  String get profileBloodGroup => 'Blood group';

  @override
  String get profileAllergies => 'Allergies';

  @override
  String get profileConditions => 'Conditions';

  @override
  String get profileEmergencyContact => 'Emergency contact';

  @override
  String get profileEmergencyPhone => 'Emergency phone';

  @override
  String get noneListed => 'None listed';

  @override
  String get notSet => 'Not set';

  @override
  String get client => 'Client';

  @override
  String clientSubtitle(String platform) {
    return '$platform patient wallet, synced through the shared Samba API.';
  }

  @override
  String get platformWeb => 'Web';

  @override
  String get platformMobile => 'Mobile';

  @override
  String get privacy => 'Privacy';

  @override
  String get privacySubtitle =>
      'GDPR-compatible architecture, off-chain data, integrity hashes.';

  @override
  String get apiConnected => 'API connected';

  @override
  String get apiUnreachable => 'API unreachable';

  @override
  String get retryConnection => 'Retry connection';

  @override
  String get editApiUrl => 'Edit API URL';

  @override
  String get buildInfo =>
      'Build v0.2.0. Mobile and web share one Railway backend.';

  @override
  String get signOut => 'Sign out';

  @override
  String get signOutTitle => 'Sign out?';

  @override
  String get signOutBody =>
      'End this session only, or sign out on every device that is using your account?';

  @override
  String get signOutThisDevice => 'This device only';

  @override
  String get signOutEverywhere => 'Every device';

  @override
  String get signOutCancel => 'Cancel';

  @override
  String get connectMobileWeb => 'Connect mobile and web';

  @override
  String get connectMobileWebHint =>
      'Phone and browser must use the same server URL. It must start with https://.';

  @override
  String get apiBaseUrl => 'API base URL';

  @override
  String get useThisSite => 'Use this site';

  @override
  String get railwayLive => 'Railway live';

  @override
  String get saveAndSync => 'Save and sync';

  @override
  String apiSetTo(String url) {
    return 'API set to $url';
  }

  @override
  String get languagePreference => 'App language';

  @override
  String get languagePreferenceHint =>
      'Choose English or French for the patient wallet.';

  @override
  String get onboardingContinue => 'Continue';

  @override
  String get onboardingGetStarted => 'Get started';

  @override
  String get onboardingSkip => 'Skip';

  @override
  String get splashLoading => 'Opening your wallet…';

  @override
  String get offlineBanner =>
      'You are offline. Changes will sync when you reconnect.';

  @override
  String get navHome => 'Home';

  @override
  String get navVisits => 'Visits';

  @override
  String get navMeds => 'Medication';

  @override
  String get navMenu => 'Menu';

  @override
  String get careMenuTitle => 'Your care';

  @override
  String get careMenuSubtitle =>
      'Visits, medication, results, care team and find care in one place.';

  @override
  String get careHubsTitle => 'Your care hubs';

  @override
  String careHubsReminders(int count) {
    return 'Care hubs · $count reminder(s)';
  }

  @override
  String get hubVisits => 'Visits';

  @override
  String get hubMeds => 'Medication';

  @override
  String get hubResults => 'Results';

  @override
  String get hubCareTeam => 'Care team';

  @override
  String get hubFindCare => 'Find care';

  @override
  String get hubBilling => 'Billing';

  @override
  String get menuVisitsTitle => 'Visits and schedule';

  @override
  String get menuVisitsSubtitle => 'Upcoming appointments and past visits';

  @override
  String get menuMedsTitle => 'Medication';

  @override
  String get menuMedsSubtitle => 'Active medication and refill requests';

  @override
  String get menuResultsTitle => 'Test results';

  @override
  String get menuResultsSubtitle => 'Labs and reports in one place';

  @override
  String get menuCareTeamTitle => 'Care team';

  @override
  String get menuCareTeamSubtitle => 'Doctors linked to your wallet';

  @override
  String get menuFindCareTitle => 'Find care';

  @override
  String get menuFindCareSubtitle => 'Clinics, urgent care, pharmacy and labs';

  @override
  String get menuBillingTitle => 'Billing and payments';

  @override
  String get menuBillingSubtitle => 'Statements, balances and pay a bill';

  @override
  String get menuShareTitle => 'Share access';

  @override
  String get menuShareSubtitle => 'Consent codes for clinic, pharmacy and lab';

  @override
  String get menuCompanionTitle => 'Health companion';

  @override
  String get menuCompanionSubtitle =>
      'Plain-language explanations of your record';

  @override
  String get menuProfileTitle => 'Profile';

  @override
  String get menuProfileSubtitle => 'Identity, language and privacy';

  @override
  String get sectionYourCare => 'Your care';

  @override
  String get sectionReminders => 'Reminders';

  @override
  String get sectionLatestVisit => 'Latest visit';

  @override
  String get sectionQuickActions => 'Quick actions';

  @override
  String get hubVisitsSubtitle => 'Schedule and past visit summaries';

  @override
  String get upcomingAppointment => 'Upcoming appointment';

  @override
  String get noVisitScheduled => 'No visit scheduled yet.';

  @override
  String get scheduleAVisit => 'Schedule a visit';

  @override
  String get bookAnotherVisit => 'Book another visit';

  @override
  String get pastVisits => 'Past visits';

  @override
  String get pastVisitsEmpty =>
      'Visit notes from your clinicians will appear here.';

  @override
  String get hubMedsSubtitle => 'View medication and request refills';

  @override
  String get refillRequests => 'Refill requests';

  @override
  String get activeMedicines => 'Active medication';

  @override
  String get medsEmpty =>
      'Prescriptions written by your care team will appear here.';

  @override
  String get details => 'Details';

  @override
  String get requestRefill => 'Request refill';

  @override
  String refillRequestedFor(String name) {
    return 'Refill requested for $name. Pharmacy will review it.';
  }

  @override
  String get hubResultsSubtitle => 'Laboratory reports from your care network';

  @override
  String get resultsEmpty =>
      'No lab results yet. When a laboratory posts a result with your consent, it shows here.';

  @override
  String get resultsOrdersTitle => 'Tests ordered for you';

  @override
  String get resultsOrdersSubtitle =>
      'Open a test here to see who ordered it and why; the result appears below once the laboratory posts it.';

  @override
  String get labOrderPending => 'Waiting for the sample';

  @override
  String get labOrderCompleted => 'Completed';

  @override
  String get labOrderCancelled => 'Cancelled';

  @override
  String get labOrderUrgent => 'Urgent';

  @override
  String get labOrderOrderedBy => 'Ordered by';

  @override
  String get hubCareTeamSubtitle =>
      'Clinicians connected through consent or booking';

  @override
  String get noCareTeamYet => 'No care team members yet.';

  @override
  String get noCareTeamHint =>
      'Share a consent code with your doctor, or book a visit from Find care.';

  @override
  String get bookVisitShort => 'Book visit';

  @override
  String relationshipLabel(String value) {
    return 'Relationship: $value';
  }

  @override
  String get hubFindCareSubtitle =>
      'Locations and doctors in your Samba network';

  @override
  String get searchCareHint => 'Search specialty, place or doctor';

  @override
  String get kindAll => 'All';

  @override
  String get kindClinics => 'Clinics';

  @override
  String get kindUrgent => 'Urgent';

  @override
  String get kindHospitals => 'Hospitals';

  @override
  String get kindPharmacy => 'Pharmacy';

  @override
  String get kindLabs => 'Labs';

  @override
  String get locationsLabel => 'Locations';

  @override
  String get doctorsLabel => 'Doctors';

  @override
  String get noLocationsMatch => 'No locations match that search.';

  @override
  String walkInWait(int minutes) {
    return 'Walk-in · ~$minutes min';
  }

  @override
  String get byAppointment => 'By appointment';

  @override
  String get bookWithDoctor => 'Book with a doctor';

  @override
  String get hubBillingSubtitle => 'Statements, balances and secure payments';

  @override
  String get payABill => 'Pay a bill';

  @override
  String get payThisAccount => 'Pay this account';

  @override
  String get payMethodCard => 'Card';

  @override
  String get payMethodMobileMoney => 'Mobile money';

  @override
  String get payMethodCash => 'Cash at desk';

  @override
  String get specialtyInternalMedicine => 'Internal medicine';

  @override
  String get specialtyPharmacy => 'Pharmacy';

  @override
  String get specialtyClinicalLaboratory => 'Clinical laboratory';

  @override
  String get specialtyOperations => 'Operations';

  @override
  String get specialtyPrimaryCare => 'Primary care';

  @override
  String get specialtyCommunityPharmacy => 'Community pharmacy';

  @override
  String get specialtyUrgentCare => 'Urgent care';

  @override
  String get specialtyHospital => 'Hospital';

  @override
  String get specialtyCardiology => 'Cardiology';

  @override
  String get specialtyGeneralPractice => 'General practice';

  @override
  String get specialtyFamilyMedicine => 'Family medicine';

  @override
  String get specialtyPediatrics => 'Pediatrics';

  @override
  String get specialtyObstetricsGynecology => 'Obstetrics & gynecology';

  @override
  String get specialtyEmergencyMedicine => 'Emergency medicine';

  @override
  String get specialtyOther => 'Other';

  @override
  String get verifyAccountTitle => 'Verify your account';

  @override
  String get verifyAccountSubtitle =>
      'Confirm your phone and email so you can always recover your wallet and receive care alerts.';

  @override
  String get verifyPhoneLabel => 'Phone';

  @override
  String get verifyEmailLabel => 'Email';

  @override
  String get verifyStatusVerified => 'Verified';

  @override
  String get verifyStatusUnverified => 'Not verified';

  @override
  String get verifyAction => 'Verify';

  @override
  String get verifyAddEmailHint => 'Add an email on your profile to verify it.';

  @override
  String get verifySendCode => 'Send code';

  @override
  String get verifySendingCode => 'Sending code…';

  @override
  String verifyCodeSentTo(String dest) {
    return 'Code sent to $dest';
  }

  @override
  String get verifyCodeLabel => '6-digit code';

  @override
  String get verifyConfirmCode => 'Confirm code';

  @override
  String get verifyConfirming => 'Checking…';

  @override
  String get verifyResend => 'Resend code';

  @override
  String verifyResendIn(int seconds) {
    return 'Resend in ${seconds}s';
  }

  @override
  String get verifySuccessPhone => 'Your phone number is verified.';

  @override
  String get verifySuccessEmail => 'Your email is verified.';

  @override
  String get verifyRequiredNote =>
      'Verification is required before you can sign in.';

  @override
  String get loginVerifyRequired =>
      'Verify your phone or email before signing in. Use Send 6-digit code to sign in and verify.';

  @override
  String get consultationNote => 'Consultation note';

  @override
  String get appointmentQueuedOffline =>
      'Appointment request queued. It will send when the API is reachable.';

  @override
  String get verifyBannerTitle => 'Verify your account';

  @override
  String get verifyBannerBody =>
      'Add a verified phone or email to secure your wallet and recovery codes.';

  @override
  String get verifyErrorEnterCode => 'Enter the 6-digit code you received.';

  @override
  String get verifyCancel => 'Cancel';

  @override
  String get privacyPolicyTitle => 'Privacy policy';

  @override
  String get privacyPolicyIntro =>
      'Samba Health is a patient-owned health wallet. This page explains what data we hold, who can see it, and the control you keep over it.';

  @override
  String get privacyUpdated => 'Last updated: 7 November 2026';

  @override
  String get privacyWhoTitle => 'Who we are';

  @override
  String get privacyWhoBody =>
      'Samba Health operates the patient wallet and the clinician portal used by participating clinics, pharmacies and laboratories in Cameroon. You own your health record. The clinic that wrote a record remains responsible for its clinical accuracy.';

  @override
  String get privacyCollectTitle => 'What we collect';

  @override
  String get privacyCollectBody =>
      'We store the details you give us (name, phone, email, date of birth, city, blood group, allergies, conditions and emergency contact), the records your care team writes (visits, prescriptions, lab results and appointments), your consent grants and access log, and your messages with clinicians and the companion. Server logs keep limited technical data, such as request time and error details, for security.';

  @override
  String get privacyWhyTitle => 'Why we use it';

  @override
  String get privacyWhyBody =>
      'We use this data only to run your wallet, to share your record with a provider you have authorised, to send login codes and care reminders, to keep an audit trail, and to meet legal and safety obligations. We do not sell health data and we do not use it for advertising.';

  @override
  String get privacyWhoSeesTitle => 'Who can see your record';

  @override
  String get privacyWhoSeesBody =>
      'A clinician can open your record only while your consent is active, scoped to their role and not expired. A pharmacy sees prescriptions, and a laboratory sees the results it is allowed to post. Revoking a grant closes access immediately; the provider keeps only the audit line that access once existed. Our operators can see consents, the audit log and the integrity ledger, but not clinical content unless it is necessary to fix a fault.';

  @override
  String get privacyAiTitle => 'The AI companion';

  @override
  String get privacyAiBody =>
      'When you ask the companion a question, the relevant parts of your own record are sent to the AI provider configured for Samba Health so the model can write an answer. The model is instructed to explain, not diagnose, and to reply in your language. We do not allow the provider to train on your data. If no provider is configured, the companion says it is unavailable instead of inventing an answer. You can use the rest of the wallet without the companion.';

  @override
  String get privacyStoreTitle => 'Where it is stored';

  @override
  String get privacyStoreBody =>
      'Health records are stored in MongoDB Atlas with encryption at rest and encryption in transit. Your device keeps an offline copy of your wallet so you can read it without a network; that copy stays on your device and is cleared when you sign out. Each written event also carries an integrity hash so tampering can be detected.';

  @override
  String get privacyRetentionTitle => 'How long we keep it';

  @override
  String get privacyRetentionBody =>
      'We keep your wallet for as long as your account exists. Consent and access records are kept for the period required to prove who saw what. When you ask us to delete your account, we remove your health record; audit lines that the law requires us to keep are retained without clinical detail.';

  @override
  String get privacyRightsTitle => 'Your rights';

  @override
  String get privacyRightsBody =>
      'You can read and export your wallet, delete your account, correct your details and withdraw any consent from Your data in your profile. For a copy of your access log or help with a request, write to the contact below; we answer within 30 days. You may also complain to the data-protection authority in your country.';

  @override
  String get privacySecurityTitle => 'Security';

  @override
  String get privacySecurityBody =>
      'Sign-in uses a 6-digit PIN stored as a one-way hash, sessions use bearer tokens, and traffic is protected by TLS. Every provider read and write is written to your audit trail. No system is perfect: if you suspect unauthorised access, revoke active consents in the app and contact us immediately.';

  @override
  String get privacyMessagesTitle => 'SMS and email';

  @override
  String get privacyMessagesBody =>
      'We use your phone number and email to send login and verification codes and, when a consent is about to expire, a renewal reminder. Delivery is handled by SMS and email providers acting on our instructions; they receive only the destination and the message needed for that delivery.';

  @override
  String get privacyChildrenTitle => 'Children';

  @override
  String get privacyChildrenBody =>
      'A person under 18 should use Samba Health with a parent or guardian, who grants consent on their behalf. Contact us if a child\'s record was created without that consent.';

  @override
  String get privacyChangesTitle => 'Changes to this policy';

  @override
  String get privacyChangesBody =>
      'If this policy changes in a way that affects your rights, we will show a notice in the app before the change takes effect. The date at the top always shows the current version.';

  @override
  String get privacyContactTitle => 'Contact us';

  @override
  String get privacyContactBody =>
      'Questions, requests or a suspected breach: privacy@samba.health. You can also speak to the clinic that holds your care relationship.';

  @override
  String get privacyClose => 'Back to profile';

  @override
  String get dataRightsTitle => 'Your data';

  @override
  String get dataRightsSubtitle => 'Download a copy or close your account';

  @override
  String get dataRightsIntro =>
      'You can download everything Samba Health holds about you, or delete your account. Deletion removes your health record; audit lines without clinical detail may be kept where the law requires it.';

  @override
  String get dataExportTitle => 'Download your record';

  @override
  String get dataExportBody =>
      'The JSON file is complete. The readable text copy is easier to open on a phone.';

  @override
  String get dataExportJson => 'Download JSON';

  @override
  String get dataExportText => 'Download readable text';

  @override
  String get dataExportCopyHint =>
      'On the web this downloads a file. On mobile the export is copied to your clipboard so you can paste it into Notes or an email.';

  @override
  String get dataExportSaved => 'Your export was downloaded.';

  @override
  String get dataExportCopied =>
      'Your export was copied to the clipboard. Paste it into a file or email to keep it.';

  @override
  String get dataDeleteTitle => 'Delete your account';

  @override
  String get dataDeleteBody =>
      'This permanently removes your health record, messages, appointments, prescriptions, lab results, referrals, care links, billing records and access tokens. You will be signed out. This cannot be undone.';

  @override
  String get dataDeleteHold =>
      'If your account is under a legal hold, deletion is blocked until the hold is released.';

  @override
  String get dataDeleteAction => 'Delete my account';

  @override
  String get dataDeleteConfirmLabel => 'Type DELETE to confirm';

  @override
  String get dataDeletePinLabel => '6-digit PIN';

  @override
  String get dataDeleteConfirmError => 'Type DELETE exactly to continue.';

  @override
  String get dataDeletePinError => 'Enter your 6-digit PIN.';

  @override
  String get dataDeleteCancel => 'Cancel';

  @override
  String get dataDeleteConfirmButton => 'Delete account';

  @override
  String get dataDeleteSuccess => 'Your account was deleted.';

  @override
  String get dataWorking => 'Working…';

  @override
  String get genericRequestFailed =>
      'Something went wrong while handling that request. Please try again.';

  @override
  String get cancel => 'Cancel';

  @override
  String get consentGrantAccess => 'Grant access';

  @override
  String get consentShareWithDoctor => 'Share with doctor';

  @override
  String get consentCardTitle => 'Consent & share codes';

  @override
  String get consentCardBody =>
      'Grant access to a doctor, pharmacist or laboratory. Every consent creates a share code you can show or copy.';

  @override
  String consentPhoneOnFile(String phone) {
    return 'Your phone on file: $phone';
  }

  @override
  String get consentQuickShare => 'Quick share with doctor';

  @override
  String get consentEmpty =>
      'No active consents yet. Tap Grant access to choose a provider role, or Quick share with doctor for a clinic code.';

  @override
  String get consentActive => 'Active consents';

  @override
  String get consentAccessLog => 'Access log';

  @override
  String get consentLogEmpty =>
      'Access events will appear here when a clinician uses your code.';

  @override
  String get consentStatusActive => 'Active';

  @override
  String get consentStatusExpired => 'Expired';

  @override
  String get consentStatusRevoked => 'Revoked';

  @override
  String consentValidUntil(String date) {
    return 'Valid until $date';
  }

  @override
  String get consentShareCodeLabel => 'SHARE CODE';

  @override
  String get consentShowCode => 'Show QR / share code';

  @override
  String get consentCopyCode => 'Copy share code';

  @override
  String consentCopied(String code) {
    return 'Copied: $code';
  }

  @override
  String consentRevokeTitle(String name) {
    return 'Revoke access for $name?';
  }

  @override
  String consentRevokeBody(String name) {
    return '$name will lose access to your health record immediately. You can grant access again later.';
  }

  @override
  String get consentKeepAccess => 'Keep access';

  @override
  String get consentRevoke => 'Revoke';

  @override
  String get consentRevokeAccess => 'Revoke access';

  @override
  String get consentRenew => 'Renew for 90 days';

  @override
  String get consentQueued => 'Queued';

  @override
  String get consentGrantTitle => 'Grant access';

  @override
  String get consentGrantIntro =>
      'Choose who can open your wallet, for how long, and for what scope.';

  @override
  String get consentProviderName => 'Provider name';

  @override
  String get consentRole => 'Role';

  @override
  String get consentDuration => 'Duration';

  @override
  String consentDays(int count) {
    return '$count days';
  }

  @override
  String get consentScope => 'Scope';

  @override
  String get consentCreating => 'Creating consent…';

  @override
  String get consentGenerate => 'Generate access code';

  @override
  String get roleDoctor => 'Doctor';

  @override
  String get rolePharmacist => 'Pharmacist';

  @override
  String get roleLaboratory => 'Laboratory';

  @override
  String get roleProvider => 'Provider';

  @override
  String get shareTitleDoctor => 'Share this with your doctor';

  @override
  String get shareTitlePharmacist => 'Share this with your pharmacist';

  @override
  String get shareTitleLaboratory => 'Share this with the laboratory';

  @override
  String get shareTitleProvider => 'Share this with your provider';

  @override
  String shareAccessLine(String role, String name) {
    return '$role access · $name';
  }

  @override
  String sharePhone(String phone) {
    return 'Phone: $phone';
  }

  @override
  String get shareHintDoctor =>
      'Your doctor pastes this code in the provider portal to link your wallet.';

  @override
  String get shareHintPharmacist =>
      'Your pharmacist pastes this code to open your prescription.';

  @override
  String get shareHintLaboratory =>
      'The laboratory pastes this code to open your lab request.';

  @override
  String get shareHintProvider =>
      'Your provider pastes this code to open the access you granted.';

  @override
  String get shareDone => 'Done';

  @override
  String get profileEditTitle => 'Edit profile';

  @override
  String get profileEditSubtitle =>
      'Update your name, details and profile picture.';

  @override
  String get profileChangePhoto => 'Change photo';

  @override
  String get profileRemovePhoto => 'Remove photo';

  @override
  String get profilePhotoTooLarge => 'Choose a photo under 900 KB.';

  @override
  String get profileFullName => 'Full name';

  @override
  String get profilePhoneLocked =>
      'Phone is your sign-in id and cannot change here.';

  @override
  String get profileSelectBirthDate => 'Select date of birth';

  @override
  String get profileUsername => 'Username';

  @override
  String get profileEmail => 'Email';

  @override
  String get profileKnownAllergies => 'Known allergies';

  @override
  String get profileAllergiesHint => 'Penicillin, peanuts';

  @override
  String get profileChronicConditions => 'Chronic conditions';

  @override
  String get profileConditionsHint => 'Hypertension';

  @override
  String get profileEmergencyContactName => 'Emergency contact name';

  @override
  String get profileSave => 'Save profile';

  @override
  String get profileSaving => 'Saving…';

  @override
  String get profileSaved => 'Profile saved.';

  @override
  String get profileSavedOffline =>
      'Profile saved offline. It will sync when the API is reachable.';

  @override
  String get profileEnterFullName => 'Enter your full name.';

  @override
  String get profileEnterCity => 'Enter your city.';

  @override
  String get profileSelectBirthDateError => 'Select your date of birth.';

  @override
  String get profileEmergencyPhoneLogin => 'Emergency phone (login codes)';

  @override
  String get profileNotSet => 'Not set';

  @override
  String get connectTitle => 'Connect mobile and web';

  @override
  String get connectBody =>
      'Phone and browser must use the same server URL. It must start with https://.';

  @override
  String get connectApiBase => 'API base URL';

  @override
  String get connectUseSite => 'Use this site';

  @override
  String get connectProduction => 'Production';

  @override
  String get connectSaveSync => 'Save and sync';

  @override
  String get connectHttpsOnly => 'Only HTTPS URLs are allowed for security.';

  @override
  String connectApiSet(String url) {
    return 'API set to $url';
  }

  @override
  String get loginIdentifierLabel => 'Username or email';

  @override
  String get loginIdentifierHint => 'username, email, phone, or Samba ID';

  @override
  String get loginSubtitle =>
      'Sign in with username or email. We send a 6-digit code to your emergency number, or you can use your PIN.';

  @override
  String get loginErrorIdentifier =>
      'Enter your username, email, phone, or Samba ID.';

  @override
  String get loginErrorCode => 'Enter the 6-digit code.';

  @override
  String get loginErrorPin => 'Enter your 6-digit PIN.';

  @override
  String get loginErrorNewPin => 'Choose a new 6-digit PIN.';

  @override
  String get loginErrorPinMismatch => 'PIN codes do not match.';

  @override
  String get loginErrorNewPinHint =>
      'Choose a new 6-digit PIN. Codes expire in 10 minutes and allow 5 attempts.';

  @override
  String get loginResetTitle => 'Reset your PIN';

  @override
  String get loginOtpTitle => 'Enter verification code';

  @override
  String get loginOtpSubtitle => 'Enter the 6-digit code.';

  @override
  String loginCodeSent(String dest) {
    return 'We sent a 6-digit code to $dest. Codes expire in 10 minutes and allow 5 attempts.';
  }

  @override
  String loginCodeSentEmergency(String dest) {
    return 'We sent a 6-digit code to your emergency number ($dest). Codes expire in 10 minutes and allow 5 attempts.';
  }

  @override
  String loginCodeSentDev(String dest, String code) {
    return 'Code sent to $dest. Dev code: $code';
  }

  @override
  String loginCodeSentEmergencyDev(String dest, String code) {
    return 'Code sent to emergency number $dest. Dev code: $code';
  }

  @override
  String get loginPinTitle => 'Enter your PIN';

  @override
  String loginPinSubtitle(String identifier) {
    return 'Use the 6-digit PIN for $identifier.';
  }

  @override
  String get loginNewPinTitle => 'Choose a new PIN';

  @override
  String get loginNewPinSubtitle =>
      'Set a new 6-digit PIN after verifying your identity. This signs you in.';

  @override
  String get loginSendCode => 'Send 6-digit code';

  @override
  String get loginSending => 'Sending…';

  @override
  String get loginUsePin => 'Use PIN instead';

  @override
  String get loginForgotPin => 'Forgot password?';

  @override
  String get loginSendCodeButton => 'Sign in';

  @override
  String get loginVerifyContinue => 'Verify and continue';

  @override
  String get loginChecking => 'Checking…';

  @override
  String get loginResend => 'Resend code';

  @override
  String get loginBack => 'Back';

  @override
  String get loginPinLabel => '6-digit PIN';

  @override
  String get loginSignInWithPin => 'Sign in with PIN';

  @override
  String get loginSigningIn => 'Signing in…';

  @override
  String get loginSendVerificationCode => 'Send verification code';

  @override
  String get loginBackToCode => 'Back to code sign-in';

  @override
  String get loginNewPinLabel => 'New 6-digit PIN';

  @override
  String get loginConfirmNewPinLabel => 'Confirm new PIN';

  @override
  String get loginSaving => 'Saving…';

  @override
  String get loginSavePin => 'Save PIN and sign in';

  @override
  String get loginCreateWallet => 'Create a new wallet';

  @override
  String get noAppointmentScheduled => 'No appointment scheduled';

  @override
  String get appointmentDeclined => 'Declined';

  @override
  String declineReasonLine(String reason) {
    return 'Reason: $reason';
  }

  @override
  String get negotiatingAvailability => 'Negotiating availability';

  @override
  String get preferredTimeAwaiting =>
      'Preferred time awaiting agreement in Messages';

  @override
  String get waitingForDoctor => 'Waiting for the doctor to validate this slot';

  @override
  String get continueInMessages => 'Continue in Messages';

  @override
  String get continueNegotiating => 'Continue negotiating in Messages';

  @override
  String get recordKindVisit => 'Visit';

  @override
  String get recordKindMedication => 'Medication';

  @override
  String get recordKindLab => 'Lab';

  @override
  String get recordKindRadiology => 'Radiology';

  @override
  String get recordKindVaccine => 'Vaccine';

  @override
  String offlinePending(int count) {
    return 'Offline. $count action(s) waiting to sync.';
  }

  @override
  String get offlineLocal => 'Offline. Records stay on this device.';

  @override
  String liveSyncing(int count) {
    return 'Live with Samba Health. Syncing $count action(s).';
  }

  @override
  String get liveRefresh => 'Live with Samba Health. Pull down to refresh.';

  @override
  String apiPending(int count) {
    return 'API unreachable. $count action(s) kept on this device.';
  }

  @override
  String get apiCached => 'API unreachable. Showing the cached record.';
}
