import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:flutter/widgets.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:intl/intl.dart' as intl;

import 'app_localizations_en.dart';
import 'app_localizations_fr.dart';

// ignore_for_file: type=lint

/// Callers can lookup localized strings with an instance of AppLocalizations
/// returned by `AppLocalizations.of(context)`.
///
/// Applications need to include `AppLocalizations.delegate()` in their app's
/// `localizationDelegates` list, and the locales they support in the app's
/// `supportedLocales` list. For example:
///
/// ```dart
/// import 'l10n/app_localizations.dart';
///
/// return MaterialApp(
///   localizationsDelegates: AppLocalizations.localizationsDelegates,
///   supportedLocales: AppLocalizations.supportedLocales,
///   home: MyApplicationHome(),
/// );
/// ```
///
/// ## Update pubspec.yaml
///
/// Please make sure to update your pubspec.yaml to include the following
/// packages:
///
/// ```yaml
/// dependencies:
///   # Internationalization support.
///   flutter_localizations:
///     sdk: flutter
///   intl: any # Use the pinned version from flutter_localizations
///
///   # Rest of dependencies
/// ```
///
/// ## iOS Applications
///
/// iOS applications define key application metadata, including supported
/// locales, in an Info.plist file that is built into the application bundle.
/// To configure the locales supported by your app, you’ll need to edit this
/// file.
///
/// First, open your project’s ios/Runner.xcworkspace Xcode workspace file.
/// Then, in the Project Navigator, open the Info.plist file under the Runner
/// project’s Runner folder.
///
/// Next, select the Information Property List item, select Add Item from the
/// Editor menu, then select Localizations from the pop-up menu.
///
/// Select and expand the newly-created Localizations item then, for each
/// locale your application supports, add a new item and select the locale
/// you wish to add from the pop-up menu in the Value field. This list should
/// be consistent with the languages listed in the AppLocalizations.supportedLocales
/// property.
abstract class AppLocalizations {
  AppLocalizations(String locale)
    : localeName = intl.Intl.canonicalizedLocale(locale.toString());

  final String localeName;

  static AppLocalizations of(BuildContext context) {
    return Localizations.of<AppLocalizations>(context, AppLocalizations)!;
  }

  static const LocalizationsDelegate<AppLocalizations> delegate =
      _AppLocalizationsDelegate();

  /// A list of this localizations delegate along with the default localizations
  /// delegates.
  ///
  /// Returns a list of localizations delegates containing this delegate along with
  /// GlobalMaterialLocalizations.delegate, GlobalCupertinoLocalizations.delegate,
  /// and GlobalWidgetsLocalizations.delegate.
  ///
  /// Additional delegates can be added by appending to this list in
  /// MaterialApp. This list does not have to be used at all if a custom list
  /// of delegates is preferred or required.
  static const List<LocalizationsDelegate<dynamic>> localizationsDelegates =
      <LocalizationsDelegate<dynamic>>[
        delegate,
        GlobalMaterialLocalizations.delegate,
        GlobalCupertinoLocalizations.delegate,
        GlobalWidgetsLocalizations.delegate,
      ];

  /// A list of this localizations delegate's supported locales.
  static const List<Locale> supportedLocales = <Locale>[
    Locale('en'),
    Locale('fr'),
  ];

  /// No description provided for @appTitle.
  ///
  /// In en, this message translates to:
  /// **'Samba Health'**
  String get appTitle;

  /// No description provided for @hospitalDigitalWallet.
  ///
  /// In en, this message translates to:
  /// **'Hospital digital wallet'**
  String get hospitalDigitalWallet;

  /// No description provided for @brandQuote.
  ///
  /// In en, this message translates to:
  /// **'I am because we are.'**
  String get brandQuote;

  /// No description provided for @navWallet.
  ///
  /// In en, this message translates to:
  /// **'Wallet'**
  String get navWallet;

  /// No description provided for @navRecords.
  ///
  /// In en, this message translates to:
  /// **'Records'**
  String get navRecords;

  /// No description provided for @navInbox.
  ///
  /// In en, this message translates to:
  /// **'Inbox'**
  String get navInbox;

  /// No description provided for @navConsent.
  ///
  /// In en, this message translates to:
  /// **'Consent'**
  String get navConsent;

  /// No description provided for @navProfile.
  ///
  /// In en, this message translates to:
  /// **'Profile'**
  String get navProfile;

  /// No description provided for @welcomeBack.
  ///
  /// In en, this message translates to:
  /// **'Welcome back'**
  String get welcomeBack;

  /// No description provided for @welcomeBackNamed.
  ///
  /// In en, this message translates to:
  /// **'Welcome back, {name}'**
  String welcomeBackNamed(String name);

  /// No description provided for @signInSubtitle.
  ///
  /// In en, this message translates to:
  /// **'Sign in with your phone and PIN. Mobile and web share the same wallet.'**
  String get signInSubtitle;

  /// No description provided for @phoneLabel.
  ///
  /// In en, this message translates to:
  /// **'Phone'**
  String get phoneLabel;

  /// No description provided for @pinLabel.
  ///
  /// In en, this message translates to:
  /// **'6-digit PIN'**
  String get pinLabel;

  /// No description provided for @signIn.
  ///
  /// In en, this message translates to:
  /// **'Sign in'**
  String get signIn;

  /// No description provided for @signingIn.
  ///
  /// In en, this message translates to:
  /// **'Signing in…'**
  String get signingIn;

  /// No description provided for @createNewWallet.
  ///
  /// In en, this message translates to:
  /// **'Create a new wallet'**
  String get createNewWallet;

  /// No description provided for @errorEnterPhone.
  ///
  /// In en, this message translates to:
  /// **'Enter your phone number.'**
  String get errorEnterPhone;

  /// No description provided for @errorEnterPin.
  ///
  /// In en, this message translates to:
  /// **'Enter your 6-digit PIN.'**
  String get errorEnterPin;

  /// No description provided for @language.
  ///
  /// In en, this message translates to:
  /// **'Language'**
  String get language;

  /// No description provided for @languageEnglish.
  ///
  /// In en, this message translates to:
  /// **'English'**
  String get languageEnglish;

  /// No description provided for @languageFrench.
  ///
  /// In en, this message translates to:
  /// **'French'**
  String get languageFrench;

  /// No description provided for @switchToFrench.
  ///
  /// In en, this message translates to:
  /// **'Français'**
  String get switchToFrench;

  /// No description provided for @switchToEnglish.
  ///
  /// In en, this message translates to:
  /// **'English'**
  String get switchToEnglish;

  /// No description provided for @createWalletTitle.
  ///
  /// In en, this message translates to:
  /// **'Create your wallet'**
  String get createWalletTitle;

  /// No description provided for @createWalletSubtitle.
  ///
  /// In en, this message translates to:
  /// **'Complete clinical profile for hospital use'**
  String get createWalletSubtitle;

  /// No description provided for @createWalletIntro.
  ///
  /// In en, this message translates to:
  /// **'Doctors need accurate identity and clinical basics before they can treat you safely.'**
  String get createWalletIntro;

  /// No description provided for @identitySection.
  ///
  /// In en, this message translates to:
  /// **'Identity'**
  String get identitySection;

  /// No description provided for @identityHint.
  ///
  /// In en, this message translates to:
  /// **'Who you are, so clinics can match the right wallet.'**
  String get identityHint;

  /// No description provided for @fullNameLabel.
  ///
  /// In en, this message translates to:
  /// **'Full name'**
  String get fullNameLabel;

  /// No description provided for @dateOfBirthLabel.
  ///
  /// In en, this message translates to:
  /// **'Date of birth'**
  String get dateOfBirthLabel;

  /// No description provided for @selectDateOfBirth.
  ///
  /// In en, this message translates to:
  /// **'Select date of birth'**
  String get selectDateOfBirth;

  /// No description provided for @sexLabel.
  ///
  /// In en, this message translates to:
  /// **'Sex'**
  String get sexLabel;

  /// No description provided for @sexFemale.
  ///
  /// In en, this message translates to:
  /// **'Female'**
  String get sexFemale;

  /// No description provided for @sexMale.
  ///
  /// In en, this message translates to:
  /// **'Male'**
  String get sexMale;

  /// No description provided for @sexOther.
  ///
  /// In en, this message translates to:
  /// **'Other'**
  String get sexOther;

  /// No description provided for @sexUnspecified.
  ///
  /// In en, this message translates to:
  /// **'Prefer not to say'**
  String get sexUnspecified;

  /// No description provided for @cityLabel.
  ///
  /// In en, this message translates to:
  /// **'City'**
  String get cityLabel;

  /// No description provided for @clinicalBasics.
  ///
  /// In en, this message translates to:
  /// **'Clinical basics'**
  String get clinicalBasics;

  /// No description provided for @clinicalBasicsHint.
  ///
  /// In en, this message translates to:
  /// **'Shared with authorised clinicians after you grant access.'**
  String get clinicalBasicsHint;

  /// No description provided for @bloodGroupLabel.
  ///
  /// In en, this message translates to:
  /// **'Blood group'**
  String get bloodGroupLabel;

  /// No description provided for @allergiesLabel.
  ///
  /// In en, this message translates to:
  /// **'Known allergies'**
  String get allergiesLabel;

  /// No description provided for @allergiesHint.
  ///
  /// In en, this message translates to:
  /// **'Penicillin, peanuts…'**
  String get allergiesHint;

  /// No description provided for @conditionsLabel.
  ///
  /// In en, this message translates to:
  /// **'Chronic conditions'**
  String get conditionsLabel;

  /// No description provided for @conditionsHint.
  ///
  /// In en, this message translates to:
  /// **'Hypertension, asthma…'**
  String get conditionsHint;

  /// No description provided for @emergencySection.
  ///
  /// In en, this message translates to:
  /// **'Emergency contact'**
  String get emergencySection;

  /// No description provided for @emergencyNameLabel.
  ///
  /// In en, this message translates to:
  /// **'Contact name'**
  String get emergencyNameLabel;

  /// No description provided for @emergencyPhoneLabel.
  ///
  /// In en, this message translates to:
  /// **'Contact phone'**
  String get emergencyPhoneLabel;

  /// No description provided for @securitySection.
  ///
  /// In en, this message translates to:
  /// **'Security'**
  String get securitySection;

  /// No description provided for @confirmPinLabel.
  ///
  /// In en, this message translates to:
  /// **'Confirm PIN'**
  String get confirmPinLabel;

  /// No description provided for @acceptTerms.
  ///
  /// In en, this message translates to:
  /// **'I accept the terms and conditions'**
  String get acceptTerms;

  /// No description provided for @readTerms.
  ///
  /// In en, this message translates to:
  /// **'Read terms'**
  String get readTerms;

  /// No description provided for @createWalletCta.
  ///
  /// In en, this message translates to:
  /// **'Create wallet'**
  String get createWalletCta;

  /// No description provided for @creatingWallet.
  ///
  /// In en, this message translates to:
  /// **'Creating…'**
  String get creatingWallet;

  /// No description provided for @alreadyHaveWallet.
  ///
  /// In en, this message translates to:
  /// **'Already have a wallet? Sign in'**
  String get alreadyHaveWallet;

  /// No description provided for @errorFullName.
  ///
  /// In en, this message translates to:
  /// **'Enter your full name.'**
  String get errorFullName;

  /// No description provided for @errorValidPhone.
  ///
  /// In en, this message translates to:
  /// **'Enter a valid phone number.'**
  String get errorValidPhone;

  /// No description provided for @errorSelectBirth.
  ///
  /// In en, this message translates to:
  /// **'Select your date of birth.'**
  String get errorSelectBirth;

  /// No description provided for @errorEnterCity.
  ///
  /// In en, this message translates to:
  /// **'Enter your city.'**
  String get errorEnterCity;

  /// No description provided for @errorSelectBlood.
  ///
  /// In en, this message translates to:
  /// **'Select your blood group.'**
  String get errorSelectBlood;

  /// No description provided for @errorChoosePin.
  ///
  /// In en, this message translates to:
  /// **'Choose a 6-digit PIN.'**
  String get errorChoosePin;

  /// No description provided for @errorPinMismatch.
  ///
  /// In en, this message translates to:
  /// **'PIN codes do not match.'**
  String get errorPinMismatch;

  /// No description provided for @errorAcceptTerms.
  ///
  /// In en, this message translates to:
  /// **'Accept the terms and conditions to continue.'**
  String get errorAcceptTerms;

  /// No description provided for @dateOfBirthHelp.
  ///
  /// In en, this message translates to:
  /// **'Date of birth'**
  String get dateOfBirthHelp;

  /// No description provided for @termsTitle.
  ///
  /// In en, this message translates to:
  /// **'Terms and conditions'**
  String get termsTitle;

  /// No description provided for @termsBody.
  ///
  /// In en, this message translates to:
  /// **'Samba Health is a digital health wallet that stores your medical visits, prescriptions, laboratory results and vaccinations. The application helps you consult your record, manage access consents and receive explanations in plain language.'**
  String get termsBody;

  /// No description provided for @termsClose.
  ///
  /// In en, this message translates to:
  /// **'I understand'**
  String get termsClose;

  /// No description provided for @helloNamed.
  ///
  /// In en, this message translates to:
  /// **'Hello {name}'**
  String helloNamed(String name);

  /// No description provided for @goOnline.
  ///
  /// In en, this message translates to:
  /// **'Go online'**
  String get goOnline;

  /// No description provided for @goOffline.
  ///
  /// In en, this message translates to:
  /// **'Go offline'**
  String get goOffline;

  /// No description provided for @healthSummary.
  ///
  /// In en, this message translates to:
  /// **'Health summary'**
  String get healthSummary;

  /// No description provided for @healthSummaryHint.
  ///
  /// In en, this message translates to:
  /// **'Blood group, height and weight need a doctor badge.'**
  String get healthSummaryHint;

  /// No description provided for @bloodGroupChip.
  ///
  /// In en, this message translates to:
  /// **'Group {type}'**
  String bloodGroupChip(String type);

  /// No description provided for @heightChip.
  ///
  /// In en, this message translates to:
  /// **'Height {value}'**
  String heightChip(String value);

  /// No description provided for @weightChip.
  ///
  /// In en, this message translates to:
  /// **'Weight {value}'**
  String weightChip(String value);

  /// No description provided for @certifiedByDoctor.
  ///
  /// In en, this message translates to:
  /// **'Certified by {name}'**
  String certifiedByDoctor(String name);

  /// No description provided for @certifiedByDoctorFacility.
  ///
  /// In en, this message translates to:
  /// **'Certified by {name} · {facility}'**
  String certifiedByDoctorFacility(String name, String facility);

  /// No description provided for @awaitingDoctorCertification.
  ///
  /// In en, this message translates to:
  /// **'Awaiting doctor certification'**
  String get awaitingDoctorCertification;

  /// No description provided for @profileHeight.
  ///
  /// In en, this message translates to:
  /// **'Height'**
  String get profileHeight;

  /// No description provided for @profileWeight.
  ///
  /// In en, this message translates to:
  /// **'Weight'**
  String get profileWeight;

  /// No description provided for @latestVisit.
  ///
  /// In en, this message translates to:
  /// **'Latest visit'**
  String get latestVisit;

  /// No description provided for @noVisitYet.
  ///
  /// In en, this message translates to:
  /// **'No visit yet. A clinician note will appear here.'**
  String get noVisitYet;

  /// No description provided for @quickActions.
  ///
  /// In en, this message translates to:
  /// **'Quick actions'**
  String get quickActions;

  /// No description provided for @shareCode.
  ///
  /// In en, this message translates to:
  /// **'Share code'**
  String get shareCode;

  /// No description provided for @askCompanion.
  ///
  /// In en, this message translates to:
  /// **'Ask companion'**
  String get askCompanion;

  /// No description provided for @medicines.
  ///
  /// In en, this message translates to:
  /// **'Medication'**
  String get medicines;

  /// No description provided for @labs.
  ///
  /// In en, this message translates to:
  /// **'Labs'**
  String get labs;

  /// No description provided for @todayLabel.
  ///
  /// In en, this message translates to:
  /// **'TODAY'**
  String get todayLabel;

  /// No description provided for @nextAppointment.
  ///
  /// In en, this message translates to:
  /// **'Next appointment'**
  String get nextAppointment;

  /// No description provided for @noClinicianBooked.
  ///
  /// In en, this message translates to:
  /// **'No clinician booked yet'**
  String get noClinicianBooked;

  /// No description provided for @bookVisitWithDoctor.
  ///
  /// In en, this message translates to:
  /// **'Book a visit with your doctor'**
  String get bookVisitWithDoctor;

  /// No description provided for @bookAppointment.
  ///
  /// In en, this message translates to:
  /// **'Book appointment'**
  String get bookAppointment;

  /// No description provided for @changeAppointment.
  ///
  /// In en, this message translates to:
  /// **'Change appointment'**
  String get changeAppointment;

  /// No description provided for @todayDate.
  ///
  /// In en, this message translates to:
  /// **'Today · {date}'**
  String todayDate(String date);

  /// No description provided for @bookVisitTitle.
  ///
  /// In en, this message translates to:
  /// **'Book a visit'**
  String get bookVisitTitle;

  /// No description provided for @bookVisitSubtitle.
  ///
  /// In en, this message translates to:
  /// **'Search the public doctor directory'**
  String get bookVisitSubtitle;

  /// No description provided for @findDoctor.
  ///
  /// In en, this message translates to:
  /// **'Find a doctor'**
  String get findDoctor;

  /// No description provided for @findDoctorHint.
  ///
  /// In en, this message translates to:
  /// **'Profiles registered on Samba Health are public to patients.'**
  String get findDoctorHint;

  /// No description provided for @searchDoctorHint.
  ///
  /// In en, this message translates to:
  /// **'Search name, specialty or facility'**
  String get searchDoctorHint;

  /// No description provided for @noDoctorsMatch.
  ///
  /// In en, this message translates to:
  /// **'No doctors match that search yet. Ask a clinician to register on the doctors portal.'**
  String get noDoctorsMatch;

  /// No description provided for @whenAndWhy.
  ///
  /// In en, this message translates to:
  /// **'When and why'**
  String get whenAndWhy;

  /// No description provided for @appointmentDay.
  ///
  /// In en, this message translates to:
  /// **'Appointment day'**
  String get appointmentDay;

  /// No description provided for @appointmentTime.
  ///
  /// In en, this message translates to:
  /// **'Appointment time'**
  String get appointmentTime;

  /// No description provided for @reasonForVisit.
  ///
  /// In en, this message translates to:
  /// **'Reason for visit'**
  String get reasonForVisit;

  /// No description provided for @bookingWith.
  ///
  /// In en, this message translates to:
  /// **'Booking with {name} at {facility}'**
  String bookingWith(String name, String facility);

  /// No description provided for @confirmAppointment.
  ///
  /// In en, this message translates to:
  /// **'Confirm appointment'**
  String get confirmAppointment;

  /// No description provided for @booking.
  ///
  /// In en, this message translates to:
  /// **'Booking…'**
  String get booking;

  /// No description provided for @selectDoctorFirst.
  ///
  /// In en, this message translates to:
  /// **'Search and select a doctor first.'**
  String get selectDoctorFirst;

  /// No description provided for @pickFutureTime.
  ///
  /// In en, this message translates to:
  /// **'Pick a time in the future.'**
  String get pickFutureTime;

  /// No description provided for @visitBookedWith.
  ///
  /// In en, this message translates to:
  /// **'Visit booked with {name}'**
  String visitBookedWith(String name);

  /// No description provided for @generalConsultation.
  ///
  /// In en, this message translates to:
  /// **'General consultation'**
  String get generalConsultation;

  /// No description provided for @consultation.
  ///
  /// In en, this message translates to:
  /// **'Consultation'**
  String get consultation;

  /// No description provided for @yearsExperience.
  ///
  /// In en, this message translates to:
  /// **'{years} yrs experience'**
  String yearsExperience(int years);

  /// No description provided for @bookVisitNegotiateHint.
  ///
  /// In en, this message translates to:
  /// **'Choose an open slot or propose another time, then continue in Messages.'**
  String get bookVisitNegotiateHint;

  /// No description provided for @selectDoctorForSlots.
  ///
  /// In en, this message translates to:
  /// **'Select a doctor to see open slots.'**
  String get selectDoctorForSlots;

  /// No description provided for @noOpenSlotsForDoctor.
  ///
  /// In en, this message translates to:
  /// **'No open slots on this day for {name}. Propose another time or try another day.'**
  String noOpenSlotsForDoctor(String name);

  /// No description provided for @pickOpenSlot.
  ///
  /// In en, this message translates to:
  /// **'Pick an open slot or propose another time.'**
  String get pickOpenSlot;

  /// No description provided for @proposeAnotherTime.
  ///
  /// In en, this message translates to:
  /// **'Propose another time'**
  String get proposeAnotherTime;

  /// No description provided for @selectedPreferredTime.
  ///
  /// In en, this message translates to:
  /// **'Preferred time · {when}'**
  String selectedPreferredTime(String when);

  /// No description provided for @openSlotsLabel.
  ///
  /// In en, this message translates to:
  /// **'Open slots'**
  String get openSlotsLabel;

  /// No description provided for @proposeTimeCta.
  ///
  /// In en, this message translates to:
  /// **'Propose time and open chat'**
  String get proposeTimeCta;

  /// No description provided for @sendingProposal.
  ///
  /// In en, this message translates to:
  /// **'Sending…'**
  String get sendingProposal;

  /// No description provided for @preferredTimeSent.
  ///
  /// In en, this message translates to:
  /// **'Preferred time sent to {name}. Continue in Messages.'**
  String preferredTimeSent(String name);

  /// No description provided for @back.
  ///
  /// In en, this message translates to:
  /// **'Back'**
  String get back;

  /// No description provided for @errorBannerHint.
  ///
  /// In en, this message translates to:
  /// **'Check the details below, then try again.'**
  String get errorBannerHint;

  /// No description provided for @recordsTitle.
  ///
  /// In en, this message translates to:
  /// **'Health records'**
  String get recordsTitle;

  /// No description provided for @recordsSubtitle.
  ///
  /// In en, this message translates to:
  /// **'Visits, medication, labs and more'**
  String get recordsSubtitle;

  /// No description provided for @filterAll.
  ///
  /// In en, this message translates to:
  /// **'All'**
  String get filterAll;

  /// No description provided for @filterVisits.
  ///
  /// In en, this message translates to:
  /// **'Visits'**
  String get filterVisits;

  /// No description provided for @filterMedicines.
  ///
  /// In en, this message translates to:
  /// **'Medication'**
  String get filterMedicines;

  /// No description provided for @filterLabs.
  ///
  /// In en, this message translates to:
  /// **'Labs'**
  String get filterLabs;

  /// No description provided for @filterVaccines.
  ///
  /// In en, this message translates to:
  /// **'Vaccines'**
  String get filterVaccines;

  /// No description provided for @noRecords.
  ///
  /// In en, this message translates to:
  /// **'No records in this filter yet.'**
  String get noRecords;

  /// No description provided for @recordDetail.
  ///
  /// In en, this message translates to:
  /// **'Record detail'**
  String get recordDetail;

  /// No description provided for @integrity.
  ///
  /// In en, this message translates to:
  /// **'Integrity'**
  String get integrity;

  /// No description provided for @facility.
  ///
  /// In en, this message translates to:
  /// **'Facility'**
  String get facility;

  /// No description provided for @clinician.
  ///
  /// In en, this message translates to:
  /// **'Clinician'**
  String get clinician;

  /// No description provided for @summary.
  ///
  /// In en, this message translates to:
  /// **'Summary'**
  String get summary;

  /// No description provided for @inboxTitle.
  ///
  /// In en, this message translates to:
  /// **'Inbox'**
  String get inboxTitle;

  /// No description provided for @inboxSubtitle.
  ///
  /// In en, this message translates to:
  /// **'Messages with your clinicians'**
  String get inboxSubtitle;

  /// No description provided for @noThreads.
  ///
  /// In en, this message translates to:
  /// **'No conversations yet. Message a doctor to start.'**
  String get noThreads;

  /// No description provided for @messageDoctor.
  ///
  /// In en, this message translates to:
  /// **'Message'**
  String get messageDoctor;

  /// No description provided for @newMessageTitle.
  ///
  /// In en, this message translates to:
  /// **'New message'**
  String get newMessageTitle;

  /// No description provided for @chooseDoctor.
  ///
  /// In en, this message translates to:
  /// **'Choose a doctor'**
  String get chooseDoctor;

  /// No description provided for @messageBody.
  ///
  /// In en, this message translates to:
  /// **'Your message'**
  String get messageBody;

  /// No description provided for @send.
  ///
  /// In en, this message translates to:
  /// **'Send'**
  String get send;

  /// No description provided for @sending.
  ///
  /// In en, this message translates to:
  /// **'Sending…'**
  String get sending;

  /// No description provided for @typeMessage.
  ///
  /// In en, this message translates to:
  /// **'Type a message'**
  String get typeMessage;

  /// No description provided for @unreadCount.
  ///
  /// In en, this message translates to:
  /// **'{count} unread'**
  String unreadCount(int count);

  /// No description provided for @consentTitle.
  ///
  /// In en, this message translates to:
  /// **'Consent'**
  String get consentTitle;

  /// No description provided for @consentSubtitle.
  ///
  /// In en, this message translates to:
  /// **'Control who can open your wallet'**
  String get consentSubtitle;

  /// No description provided for @activeGrants.
  ///
  /// In en, this message translates to:
  /// **'Active grants'**
  String get activeGrants;

  /// No description provided for @noGrants.
  ///
  /// In en, this message translates to:
  /// **'No active shares. Create a share code for your doctor.'**
  String get noGrants;

  /// No description provided for @createShareCode.
  ///
  /// In en, this message translates to:
  /// **'Create share code'**
  String get createShareCode;

  /// No description provided for @revoke.
  ///
  /// In en, this message translates to:
  /// **'Revoke'**
  String get revoke;

  /// No description provided for @shareCodeTitle.
  ///
  /// In en, this message translates to:
  /// **'Share with a doctor'**
  String get shareCodeTitle;

  /// No description provided for @shareCodeHint.
  ///
  /// In en, this message translates to:
  /// **'Show this code to your clinician. It expires after use or time.'**
  String get shareCodeHint;

  /// No description provided for @copyCode.
  ///
  /// In en, this message translates to:
  /// **'Copy code'**
  String get copyCode;

  /// No description provided for @codeCopied.
  ///
  /// In en, this message translates to:
  /// **'Share code copied'**
  String get codeCopied;

  /// No description provided for @close.
  ///
  /// In en, this message translates to:
  /// **'Close'**
  String get close;

  /// No description provided for @companionTitle.
  ///
  /// In en, this message translates to:
  /// **'Health companion'**
  String get companionTitle;

  /// No description provided for @companionSubtitle.
  ///
  /// In en, this message translates to:
  /// **'Plain-language explanations'**
  String get companionSubtitle;

  /// No description provided for @companionHint.
  ///
  /// In en, this message translates to:
  /// **'Ask about a visit, medicine or lab result'**
  String get companionHint;

  /// No description provided for @ask.
  ///
  /// In en, this message translates to:
  /// **'Ask'**
  String get ask;

  /// No description provided for @profilePhone.
  ///
  /// In en, this message translates to:
  /// **'Phone'**
  String get profilePhone;

  /// No description provided for @profileBirthDate.
  ///
  /// In en, this message translates to:
  /// **'Birth date'**
  String get profileBirthDate;

  /// No description provided for @profileSex.
  ///
  /// In en, this message translates to:
  /// **'Sex'**
  String get profileSex;

  /// No description provided for @profileCity.
  ///
  /// In en, this message translates to:
  /// **'City'**
  String get profileCity;

  /// No description provided for @profileBloodGroup.
  ///
  /// In en, this message translates to:
  /// **'Blood group'**
  String get profileBloodGroup;

  /// No description provided for @profileAllergies.
  ///
  /// In en, this message translates to:
  /// **'Allergies'**
  String get profileAllergies;

  /// No description provided for @profileConditions.
  ///
  /// In en, this message translates to:
  /// **'Conditions'**
  String get profileConditions;

  /// No description provided for @profileEmergencyContact.
  ///
  /// In en, this message translates to:
  /// **'Emergency contact'**
  String get profileEmergencyContact;

  /// No description provided for @profileEmergencyPhone.
  ///
  /// In en, this message translates to:
  /// **'Emergency phone'**
  String get profileEmergencyPhone;

  /// No description provided for @noneListed.
  ///
  /// In en, this message translates to:
  /// **'None listed'**
  String get noneListed;

  /// No description provided for @notSet.
  ///
  /// In en, this message translates to:
  /// **'Not set'**
  String get notSet;

  /// No description provided for @client.
  ///
  /// In en, this message translates to:
  /// **'Client'**
  String get client;

  /// No description provided for @clientSubtitle.
  ///
  /// In en, this message translates to:
  /// **'{platform} patient wallet, synced through the shared Samba API.'**
  String clientSubtitle(String platform);

  /// No description provided for @platformWeb.
  ///
  /// In en, this message translates to:
  /// **'Web'**
  String get platformWeb;

  /// No description provided for @platformMobile.
  ///
  /// In en, this message translates to:
  /// **'Mobile'**
  String get platformMobile;

  /// No description provided for @privacy.
  ///
  /// In en, this message translates to:
  /// **'Privacy'**
  String get privacy;

  /// No description provided for @privacySubtitle.
  ///
  /// In en, this message translates to:
  /// **'GDPR-compatible architecture, off-chain data, integrity hashes.'**
  String get privacySubtitle;

  /// No description provided for @apiConnected.
  ///
  /// In en, this message translates to:
  /// **'API connected'**
  String get apiConnected;

  /// No description provided for @apiUnreachable.
  ///
  /// In en, this message translates to:
  /// **'API unreachable'**
  String get apiUnreachable;

  /// No description provided for @retryConnection.
  ///
  /// In en, this message translates to:
  /// **'Retry connection'**
  String get retryConnection;

  /// No description provided for @editApiUrl.
  ///
  /// In en, this message translates to:
  /// **'Edit API URL'**
  String get editApiUrl;

  /// No description provided for @buildInfo.
  ///
  /// In en, this message translates to:
  /// **'Build v0.2.0. Mobile and web share one Railway backend.'**
  String get buildInfo;

  /// No description provided for @signOut.
  ///
  /// In en, this message translates to:
  /// **'Sign out'**
  String get signOut;

  /// No description provided for @signOutTitle.
  ///
  /// In en, this message translates to:
  /// **'Sign out?'**
  String get signOutTitle;

  /// No description provided for @signOutBody.
  ///
  /// In en, this message translates to:
  /// **'End this session only, or sign out on every device that is using your account?'**
  String get signOutBody;

  /// No description provided for @signOutThisDevice.
  ///
  /// In en, this message translates to:
  /// **'This device only'**
  String get signOutThisDevice;

  /// No description provided for @signOutEverywhere.
  ///
  /// In en, this message translates to:
  /// **'Every device'**
  String get signOutEverywhere;

  /// No description provided for @signOutCancel.
  ///
  /// In en, this message translates to:
  /// **'Cancel'**
  String get signOutCancel;

  /// No description provided for @connectMobileWeb.
  ///
  /// In en, this message translates to:
  /// **'Connect mobile and web'**
  String get connectMobileWeb;

  /// No description provided for @connectMobileWebHint.
  ///
  /// In en, this message translates to:
  /// **'Phone and browser must use the same server URL. It must start with https://.'**
  String get connectMobileWebHint;

  /// No description provided for @apiBaseUrl.
  ///
  /// In en, this message translates to:
  /// **'API base URL'**
  String get apiBaseUrl;

  /// No description provided for @useThisSite.
  ///
  /// In en, this message translates to:
  /// **'Use this site'**
  String get useThisSite;

  /// No description provided for @railwayLive.
  ///
  /// In en, this message translates to:
  /// **'Railway live'**
  String get railwayLive;

  /// No description provided for @saveAndSync.
  ///
  /// In en, this message translates to:
  /// **'Save and sync'**
  String get saveAndSync;

  /// No description provided for @apiSetTo.
  ///
  /// In en, this message translates to:
  /// **'API set to {url}'**
  String apiSetTo(String url);

  /// No description provided for @languagePreference.
  ///
  /// In en, this message translates to:
  /// **'App language'**
  String get languagePreference;

  /// No description provided for @languagePreferenceHint.
  ///
  /// In en, this message translates to:
  /// **'Choose English or French for the patient wallet.'**
  String get languagePreferenceHint;

  /// No description provided for @onboardingContinue.
  ///
  /// In en, this message translates to:
  /// **'Continue'**
  String get onboardingContinue;

  /// No description provided for @onboardingGetStarted.
  ///
  /// In en, this message translates to:
  /// **'Get started'**
  String get onboardingGetStarted;

  /// No description provided for @onboardingSkip.
  ///
  /// In en, this message translates to:
  /// **'Skip'**
  String get onboardingSkip;

  /// No description provided for @splashLoading.
  ///
  /// In en, this message translates to:
  /// **'Opening your wallet…'**
  String get splashLoading;

  /// No description provided for @offlineBanner.
  ///
  /// In en, this message translates to:
  /// **'You are offline. Changes will sync when you reconnect.'**
  String get offlineBanner;

  /// No description provided for @navHome.
  ///
  /// In en, this message translates to:
  /// **'Home'**
  String get navHome;

  /// No description provided for @navVisits.
  ///
  /// In en, this message translates to:
  /// **'Visits'**
  String get navVisits;

  /// No description provided for @navMeds.
  ///
  /// In en, this message translates to:
  /// **'Medication'**
  String get navMeds;

  /// No description provided for @navMenu.
  ///
  /// In en, this message translates to:
  /// **'Menu'**
  String get navMenu;

  /// No description provided for @careMenuTitle.
  ///
  /// In en, this message translates to:
  /// **'Your care'**
  String get careMenuTitle;

  /// No description provided for @careMenuSubtitle.
  ///
  /// In en, this message translates to:
  /// **'Visits, medication, results, care team and find care in one place.'**
  String get careMenuSubtitle;

  /// No description provided for @careHubsTitle.
  ///
  /// In en, this message translates to:
  /// **'Your care hubs'**
  String get careHubsTitle;

  /// No description provided for @careHubsReminders.
  ///
  /// In en, this message translates to:
  /// **'Care hubs · {count} reminder(s)'**
  String careHubsReminders(int count);

  /// No description provided for @hubVisits.
  ///
  /// In en, this message translates to:
  /// **'Visits'**
  String get hubVisits;

  /// No description provided for @hubMeds.
  ///
  /// In en, this message translates to:
  /// **'Medication'**
  String get hubMeds;

  /// No description provided for @hubResults.
  ///
  /// In en, this message translates to:
  /// **'Results'**
  String get hubResults;

  /// No description provided for @hubCareTeam.
  ///
  /// In en, this message translates to:
  /// **'Care team'**
  String get hubCareTeam;

  /// No description provided for @hubFindCare.
  ///
  /// In en, this message translates to:
  /// **'Find care'**
  String get hubFindCare;

  /// No description provided for @hubBilling.
  ///
  /// In en, this message translates to:
  /// **'Billing'**
  String get hubBilling;

  /// No description provided for @menuVisitsTitle.
  ///
  /// In en, this message translates to:
  /// **'Visits and schedule'**
  String get menuVisitsTitle;

  /// No description provided for @menuVisitsSubtitle.
  ///
  /// In en, this message translates to:
  /// **'Upcoming appointments and past visits'**
  String get menuVisitsSubtitle;

  /// No description provided for @menuMedsTitle.
  ///
  /// In en, this message translates to:
  /// **'Medication'**
  String get menuMedsTitle;

  /// No description provided for @menuMedsSubtitle.
  ///
  /// In en, this message translates to:
  /// **'Active medication and refill requests'**
  String get menuMedsSubtitle;

  /// No description provided for @menuResultsTitle.
  ///
  /// In en, this message translates to:
  /// **'Test results'**
  String get menuResultsTitle;

  /// No description provided for @menuResultsSubtitle.
  ///
  /// In en, this message translates to:
  /// **'Labs and reports in one place'**
  String get menuResultsSubtitle;

  /// No description provided for @menuCareTeamTitle.
  ///
  /// In en, this message translates to:
  /// **'Care team'**
  String get menuCareTeamTitle;

  /// No description provided for @menuCareTeamSubtitle.
  ///
  /// In en, this message translates to:
  /// **'Doctors linked to your wallet'**
  String get menuCareTeamSubtitle;

  /// No description provided for @menuFindCareTitle.
  ///
  /// In en, this message translates to:
  /// **'Find care'**
  String get menuFindCareTitle;

  /// No description provided for @menuFindCareSubtitle.
  ///
  /// In en, this message translates to:
  /// **'Clinics, urgent care, pharmacy and labs'**
  String get menuFindCareSubtitle;

  /// No description provided for @menuBillingTitle.
  ///
  /// In en, this message translates to:
  /// **'Billing and payments'**
  String get menuBillingTitle;

  /// No description provided for @menuBillingSubtitle.
  ///
  /// In en, this message translates to:
  /// **'Statements, balances and pay a bill'**
  String get menuBillingSubtitle;

  /// No description provided for @menuShareTitle.
  ///
  /// In en, this message translates to:
  /// **'Share access'**
  String get menuShareTitle;

  /// No description provided for @menuShareSubtitle.
  ///
  /// In en, this message translates to:
  /// **'Consent codes for clinic, pharmacy and lab'**
  String get menuShareSubtitle;

  /// No description provided for @menuCompanionTitle.
  ///
  /// In en, this message translates to:
  /// **'Health companion'**
  String get menuCompanionTitle;

  /// No description provided for @menuCompanionSubtitle.
  ///
  /// In en, this message translates to:
  /// **'Plain-language explanations of your record'**
  String get menuCompanionSubtitle;

  /// No description provided for @menuProfileTitle.
  ///
  /// In en, this message translates to:
  /// **'Profile'**
  String get menuProfileTitle;

  /// No description provided for @menuProfileSubtitle.
  ///
  /// In en, this message translates to:
  /// **'Identity, language and privacy'**
  String get menuProfileSubtitle;

  /// No description provided for @sectionYourCare.
  ///
  /// In en, this message translates to:
  /// **'Your care'**
  String get sectionYourCare;

  /// No description provided for @sectionReminders.
  ///
  /// In en, this message translates to:
  /// **'Reminders'**
  String get sectionReminders;

  /// No description provided for @sectionLatestVisit.
  ///
  /// In en, this message translates to:
  /// **'Latest visit'**
  String get sectionLatestVisit;

  /// No description provided for @sectionQuickActions.
  ///
  /// In en, this message translates to:
  /// **'Quick actions'**
  String get sectionQuickActions;

  /// No description provided for @hubVisitsSubtitle.
  ///
  /// In en, this message translates to:
  /// **'Schedule and past visit summaries'**
  String get hubVisitsSubtitle;

  /// No description provided for @upcomingAppointment.
  ///
  /// In en, this message translates to:
  /// **'Upcoming appointment'**
  String get upcomingAppointment;

  /// No description provided for @noVisitScheduled.
  ///
  /// In en, this message translates to:
  /// **'No visit scheduled yet.'**
  String get noVisitScheduled;

  /// No description provided for @scheduleAVisit.
  ///
  /// In en, this message translates to:
  /// **'Schedule a visit'**
  String get scheduleAVisit;

  /// No description provided for @bookAnotherVisit.
  ///
  /// In en, this message translates to:
  /// **'Book another visit'**
  String get bookAnotherVisit;

  /// No description provided for @pastVisits.
  ///
  /// In en, this message translates to:
  /// **'Past visits'**
  String get pastVisits;

  /// No description provided for @pastVisitsEmpty.
  ///
  /// In en, this message translates to:
  /// **'Visit notes from your clinicians will appear here.'**
  String get pastVisitsEmpty;

  /// No description provided for @hubMedsSubtitle.
  ///
  /// In en, this message translates to:
  /// **'View medication and request refills'**
  String get hubMedsSubtitle;

  /// No description provided for @refillRequests.
  ///
  /// In en, this message translates to:
  /// **'Refill requests'**
  String get refillRequests;

  /// No description provided for @activeMedicines.
  ///
  /// In en, this message translates to:
  /// **'Active medication'**
  String get activeMedicines;

  /// No description provided for @medsEmpty.
  ///
  /// In en, this message translates to:
  /// **'Prescriptions written by your care team will appear here.'**
  String get medsEmpty;

  /// No description provided for @details.
  ///
  /// In en, this message translates to:
  /// **'Details'**
  String get details;

  /// No description provided for @requestRefill.
  ///
  /// In en, this message translates to:
  /// **'Request refill'**
  String get requestRefill;

  /// No description provided for @refillRequestedFor.
  ///
  /// In en, this message translates to:
  /// **'Refill requested for {name}. Pharmacy will review it.'**
  String refillRequestedFor(String name);

  /// No description provided for @hubResultsSubtitle.
  ///
  /// In en, this message translates to:
  /// **'Laboratory reports from your care network'**
  String get hubResultsSubtitle;

  /// No description provided for @resultsEmpty.
  ///
  /// In en, this message translates to:
  /// **'No lab results yet. When a laboratory posts a result with your consent, it shows here.'**
  String get resultsEmpty;

  /// No description provided for @resultsOrdersTitle.
  ///
  /// In en, this message translates to:
  /// **'Tests ordered for you'**
  String get resultsOrdersTitle;

  /// No description provided for @resultsOrdersSubtitle.
  ///
  /// In en, this message translates to:
  /// **'Open a test here to see who ordered it and why; the result appears below once the laboratory posts it.'**
  String get resultsOrdersSubtitle;

  /// No description provided for @labOrderPending.
  ///
  /// In en, this message translates to:
  /// **'Waiting for the sample'**
  String get labOrderPending;

  /// No description provided for @labOrderCompleted.
  ///
  /// In en, this message translates to:
  /// **'Completed'**
  String get labOrderCompleted;

  /// No description provided for @labOrderCancelled.
  ///
  /// In en, this message translates to:
  /// **'Cancelled'**
  String get labOrderCancelled;

  /// No description provided for @labOrderUrgent.
  ///
  /// In en, this message translates to:
  /// **'Urgent'**
  String get labOrderUrgent;

  /// No description provided for @labOrderOrderedBy.
  ///
  /// In en, this message translates to:
  /// **'Ordered by'**
  String get labOrderOrderedBy;

  /// No description provided for @hubCareTeamSubtitle.
  ///
  /// In en, this message translates to:
  /// **'Clinicians connected through consent or booking'**
  String get hubCareTeamSubtitle;

  /// No description provided for @noCareTeamYet.
  ///
  /// In en, this message translates to:
  /// **'No care team members yet.'**
  String get noCareTeamYet;

  /// No description provided for @noCareTeamHint.
  ///
  /// In en, this message translates to:
  /// **'Share a consent code with your doctor, or book a visit from Find care.'**
  String get noCareTeamHint;

  /// No description provided for @bookVisitShort.
  ///
  /// In en, this message translates to:
  /// **'Book visit'**
  String get bookVisitShort;

  /// No description provided for @relationshipLabel.
  ///
  /// In en, this message translates to:
  /// **'Relationship: {value}'**
  String relationshipLabel(String value);

  /// No description provided for @hubFindCareSubtitle.
  ///
  /// In en, this message translates to:
  /// **'Locations and doctors in your Samba network'**
  String get hubFindCareSubtitle;

  /// No description provided for @searchCareHint.
  ///
  /// In en, this message translates to:
  /// **'Search specialty, place or doctor'**
  String get searchCareHint;

  /// No description provided for @kindAll.
  ///
  /// In en, this message translates to:
  /// **'All'**
  String get kindAll;

  /// No description provided for @kindClinics.
  ///
  /// In en, this message translates to:
  /// **'Clinics'**
  String get kindClinics;

  /// No description provided for @kindUrgent.
  ///
  /// In en, this message translates to:
  /// **'Urgent'**
  String get kindUrgent;

  /// No description provided for @kindHospitals.
  ///
  /// In en, this message translates to:
  /// **'Hospitals'**
  String get kindHospitals;

  /// No description provided for @kindPharmacy.
  ///
  /// In en, this message translates to:
  /// **'Pharmacy'**
  String get kindPharmacy;

  /// No description provided for @kindLabs.
  ///
  /// In en, this message translates to:
  /// **'Labs'**
  String get kindLabs;

  /// No description provided for @locationsLabel.
  ///
  /// In en, this message translates to:
  /// **'Locations'**
  String get locationsLabel;

  /// No description provided for @doctorsLabel.
  ///
  /// In en, this message translates to:
  /// **'Doctors'**
  String get doctorsLabel;

  /// No description provided for @noLocationsMatch.
  ///
  /// In en, this message translates to:
  /// **'No locations match that search.'**
  String get noLocationsMatch;

  /// No description provided for @walkInWait.
  ///
  /// In en, this message translates to:
  /// **'Walk-in · ~{minutes} min'**
  String walkInWait(int minutes);

  /// No description provided for @byAppointment.
  ///
  /// In en, this message translates to:
  /// **'By appointment'**
  String get byAppointment;

  /// No description provided for @bookWithDoctor.
  ///
  /// In en, this message translates to:
  /// **'Book with a doctor'**
  String get bookWithDoctor;

  /// No description provided for @hubBillingSubtitle.
  ///
  /// In en, this message translates to:
  /// **'Statements, balances and secure payments'**
  String get hubBillingSubtitle;

  /// No description provided for @payABill.
  ///
  /// In en, this message translates to:
  /// **'Pay a bill'**
  String get payABill;

  /// No description provided for @payThisAccount.
  ///
  /// In en, this message translates to:
  /// **'Pay this account'**
  String get payThisAccount;

  /// No description provided for @payMethodCard.
  ///
  /// In en, this message translates to:
  /// **'Card'**
  String get payMethodCard;

  /// No description provided for @payMethodMobileMoney.
  ///
  /// In en, this message translates to:
  /// **'Mobile money'**
  String get payMethodMobileMoney;

  /// No description provided for @payMethodCash.
  ///
  /// In en, this message translates to:
  /// **'Cash at desk'**
  String get payMethodCash;

  /// No description provided for @specialtyInternalMedicine.
  ///
  /// In en, this message translates to:
  /// **'Internal medicine'**
  String get specialtyInternalMedicine;

  /// No description provided for @specialtyPharmacy.
  ///
  /// In en, this message translates to:
  /// **'Pharmacy'**
  String get specialtyPharmacy;

  /// No description provided for @specialtyClinicalLaboratory.
  ///
  /// In en, this message translates to:
  /// **'Clinical laboratory'**
  String get specialtyClinicalLaboratory;

  /// No description provided for @specialtyOperations.
  ///
  /// In en, this message translates to:
  /// **'Operations'**
  String get specialtyOperations;

  /// No description provided for @specialtyPrimaryCare.
  ///
  /// In en, this message translates to:
  /// **'Primary care'**
  String get specialtyPrimaryCare;

  /// No description provided for @specialtyCommunityPharmacy.
  ///
  /// In en, this message translates to:
  /// **'Community pharmacy'**
  String get specialtyCommunityPharmacy;

  /// No description provided for @specialtyUrgentCare.
  ///
  /// In en, this message translates to:
  /// **'Urgent care'**
  String get specialtyUrgentCare;

  /// No description provided for @specialtyHospital.
  ///
  /// In en, this message translates to:
  /// **'Hospital'**
  String get specialtyHospital;

  /// No description provided for @specialtyCardiology.
  ///
  /// In en, this message translates to:
  /// **'Cardiology'**
  String get specialtyCardiology;

  /// No description provided for @specialtyGeneralPractice.
  ///
  /// In en, this message translates to:
  /// **'General practice'**
  String get specialtyGeneralPractice;

  /// No description provided for @specialtyFamilyMedicine.
  ///
  /// In en, this message translates to:
  /// **'Family medicine'**
  String get specialtyFamilyMedicine;

  /// No description provided for @specialtyPediatrics.
  ///
  /// In en, this message translates to:
  /// **'Pediatrics'**
  String get specialtyPediatrics;

  /// No description provided for @specialtyObstetricsGynecology.
  ///
  /// In en, this message translates to:
  /// **'Obstetrics & gynecology'**
  String get specialtyObstetricsGynecology;

  /// No description provided for @specialtyEmergencyMedicine.
  ///
  /// In en, this message translates to:
  /// **'Emergency medicine'**
  String get specialtyEmergencyMedicine;

  /// No description provided for @specialtyOther.
  ///
  /// In en, this message translates to:
  /// **'Other'**
  String get specialtyOther;

  /// No description provided for @verifyAccountTitle.
  ///
  /// In en, this message translates to:
  /// **'Verify your account'**
  String get verifyAccountTitle;

  /// No description provided for @verifyAccountSubtitle.
  ///
  /// In en, this message translates to:
  /// **'Confirm your phone and email so you can always recover your wallet and receive care alerts.'**
  String get verifyAccountSubtitle;

  /// No description provided for @verifyPhoneLabel.
  ///
  /// In en, this message translates to:
  /// **'Phone'**
  String get verifyPhoneLabel;

  /// No description provided for @verifyEmailLabel.
  ///
  /// In en, this message translates to:
  /// **'Email'**
  String get verifyEmailLabel;

  /// No description provided for @verifyStatusVerified.
  ///
  /// In en, this message translates to:
  /// **'Verified'**
  String get verifyStatusVerified;

  /// No description provided for @verifyStatusUnverified.
  ///
  /// In en, this message translates to:
  /// **'Not verified'**
  String get verifyStatusUnverified;

  /// No description provided for @verifyAction.
  ///
  /// In en, this message translates to:
  /// **'Verify'**
  String get verifyAction;

  /// No description provided for @verifyAddEmailHint.
  ///
  /// In en, this message translates to:
  /// **'Add an email on your profile to verify it.'**
  String get verifyAddEmailHint;

  /// No description provided for @verifySendCode.
  ///
  /// In en, this message translates to:
  /// **'Send code'**
  String get verifySendCode;

  /// No description provided for @verifySendingCode.
  ///
  /// In en, this message translates to:
  /// **'Sending code…'**
  String get verifySendingCode;

  /// No description provided for @verifyCodeSentTo.
  ///
  /// In en, this message translates to:
  /// **'Code sent to {dest}'**
  String verifyCodeSentTo(String dest);

  /// No description provided for @verifyCodeLabel.
  ///
  /// In en, this message translates to:
  /// **'6-digit code'**
  String get verifyCodeLabel;

  /// No description provided for @verifyConfirmCode.
  ///
  /// In en, this message translates to:
  /// **'Confirm code'**
  String get verifyConfirmCode;

  /// No description provided for @verifyConfirming.
  ///
  /// In en, this message translates to:
  /// **'Checking…'**
  String get verifyConfirming;

  /// No description provided for @verifyResend.
  ///
  /// In en, this message translates to:
  /// **'Resend code'**
  String get verifyResend;

  /// No description provided for @verifyResendIn.
  ///
  /// In en, this message translates to:
  /// **'Resend in {seconds}s'**
  String verifyResendIn(int seconds);

  /// No description provided for @verifySuccessPhone.
  ///
  /// In en, this message translates to:
  /// **'Your phone number is verified.'**
  String get verifySuccessPhone;

  /// No description provided for @verifySuccessEmail.
  ///
  /// In en, this message translates to:
  /// **'Your email is verified.'**
  String get verifySuccessEmail;

  /// No description provided for @verifyRequiredNote.
  ///
  /// In en, this message translates to:
  /// **'Verification is required before you can sign in.'**
  String get verifyRequiredNote;

  /// No description provided for @loginVerifyRequired.
  ///
  /// In en, this message translates to:
  /// **'Verify your phone or email before signing in. Use Send 6-digit code to sign in and verify.'**
  String get loginVerifyRequired;

  /// No description provided for @consultationNote.
  ///
  /// In en, this message translates to:
  /// **'Consultation note'**
  String get consultationNote;

  /// No description provided for @appointmentQueuedOffline.
  ///
  /// In en, this message translates to:
  /// **'Appointment request queued. It will send when the API is reachable.'**
  String get appointmentQueuedOffline;

  /// No description provided for @verifyBannerTitle.
  ///
  /// In en, this message translates to:
  /// **'Verify your account'**
  String get verifyBannerTitle;

  /// No description provided for @verifyBannerBody.
  ///
  /// In en, this message translates to:
  /// **'Add a verified phone or email to secure your wallet and recovery codes.'**
  String get verifyBannerBody;

  /// No description provided for @verifyErrorEnterCode.
  ///
  /// In en, this message translates to:
  /// **'Enter the 6-digit code you received.'**
  String get verifyErrorEnterCode;

  /// No description provided for @verifyCancel.
  ///
  /// In en, this message translates to:
  /// **'Cancel'**
  String get verifyCancel;

  /// No description provided for @privacyPolicyTitle.
  ///
  /// In en, this message translates to:
  /// **'Privacy policy'**
  String get privacyPolicyTitle;

  /// No description provided for @privacyPolicyIntro.
  ///
  /// In en, this message translates to:
  /// **'Samba Health is a patient-owned health wallet. This page explains what data we hold, who can see it, and the control you keep over it.'**
  String get privacyPolicyIntro;

  /// No description provided for @privacyUpdated.
  ///
  /// In en, this message translates to:
  /// **'Last updated: 7 November 2026'**
  String get privacyUpdated;

  /// No description provided for @privacyWhoTitle.
  ///
  /// In en, this message translates to:
  /// **'Who we are'**
  String get privacyWhoTitle;

  /// No description provided for @privacyWhoBody.
  ///
  /// In en, this message translates to:
  /// **'Samba Health operates the patient wallet and the clinician portal used by participating clinics, pharmacies and laboratories in Cameroon. You own your health record. The clinic that wrote a record remains responsible for its clinical accuracy.'**
  String get privacyWhoBody;

  /// No description provided for @privacyCollectTitle.
  ///
  /// In en, this message translates to:
  /// **'What we collect'**
  String get privacyCollectTitle;

  /// No description provided for @privacyCollectBody.
  ///
  /// In en, this message translates to:
  /// **'We store the details you give us (name, phone, email, date of birth, city, blood group, allergies, conditions and emergency contact), the records your care team writes (visits, prescriptions, lab results and appointments), your consent grants and access log, and your messages with clinicians and the companion. Server logs keep limited technical data, such as request time and error details, for security.'**
  String get privacyCollectBody;

  /// No description provided for @privacyWhyTitle.
  ///
  /// In en, this message translates to:
  /// **'Why we use it'**
  String get privacyWhyTitle;

  /// No description provided for @privacyWhyBody.
  ///
  /// In en, this message translates to:
  /// **'We use this data only to run your wallet, to share your record with a provider you have authorised, to send login codes and care reminders, to keep an audit trail, and to meet legal and safety obligations. We do not sell health data and we do not use it for advertising.'**
  String get privacyWhyBody;

  /// No description provided for @privacyWhoSeesTitle.
  ///
  /// In en, this message translates to:
  /// **'Who can see your record'**
  String get privacyWhoSeesTitle;

  /// No description provided for @privacyWhoSeesBody.
  ///
  /// In en, this message translates to:
  /// **'A clinician can open your record only while your consent is active, scoped to their role and not expired. A pharmacy sees prescriptions, and a laboratory sees the results it is allowed to post. Revoking a grant closes access immediately; the provider keeps only the audit line that access once existed. Our operators can see consents, the audit log and the integrity ledger, but not clinical content unless it is necessary to fix a fault.'**
  String get privacyWhoSeesBody;

  /// No description provided for @privacyAiTitle.
  ///
  /// In en, this message translates to:
  /// **'The AI companion'**
  String get privacyAiTitle;

  /// No description provided for @privacyAiBody.
  ///
  /// In en, this message translates to:
  /// **'When you ask the companion a question, the relevant parts of your own record are sent to the AI provider configured for Samba Health so the model can write an answer. The model is instructed to explain, not diagnose, and to reply in your language. We do not allow the provider to train on your data. If no provider is configured, the companion says it is unavailable instead of inventing an answer. You can use the rest of the wallet without the companion.'**
  String get privacyAiBody;

  /// No description provided for @privacyStoreTitle.
  ///
  /// In en, this message translates to:
  /// **'Where it is stored'**
  String get privacyStoreTitle;

  /// No description provided for @privacyStoreBody.
  ///
  /// In en, this message translates to:
  /// **'Health records are stored in MongoDB Atlas with encryption at rest and encryption in transit. Your device keeps an offline copy of your wallet so you can read it without a network; that copy stays on your device and is cleared when you sign out. Each written event also carries an integrity hash so tampering can be detected.'**
  String get privacyStoreBody;

  /// No description provided for @privacyRetentionTitle.
  ///
  /// In en, this message translates to:
  /// **'How long we keep it'**
  String get privacyRetentionTitle;

  /// No description provided for @privacyRetentionBody.
  ///
  /// In en, this message translates to:
  /// **'We keep your wallet for as long as your account exists. Consent and access records are kept for the period required to prove who saw what. When you ask us to delete your account, we remove your health record; audit lines that the law requires us to keep are retained without clinical detail.'**
  String get privacyRetentionBody;

  /// No description provided for @privacyRightsTitle.
  ///
  /// In en, this message translates to:
  /// **'Your rights'**
  String get privacyRightsTitle;

  /// No description provided for @privacyRightsBody.
  ///
  /// In en, this message translates to:
  /// **'You can read and export your wallet, delete your account, correct your details and withdraw any consent from Your data in your profile. For a copy of your access log or help with a request, write to the contact below; we answer within 30 days. You may also complain to the data-protection authority in your country.'**
  String get privacyRightsBody;

  /// No description provided for @privacySecurityTitle.
  ///
  /// In en, this message translates to:
  /// **'Security'**
  String get privacySecurityTitle;

  /// No description provided for @privacySecurityBody.
  ///
  /// In en, this message translates to:
  /// **'Sign-in uses a 6-digit PIN stored as a one-way hash, sessions use bearer tokens, and traffic is protected by TLS. Every provider read and write is written to your audit trail. No system is perfect: if you suspect unauthorised access, revoke active consents in the app and contact us immediately.'**
  String get privacySecurityBody;

  /// No description provided for @privacyMessagesTitle.
  ///
  /// In en, this message translates to:
  /// **'SMS and email'**
  String get privacyMessagesTitle;

  /// No description provided for @privacyMessagesBody.
  ///
  /// In en, this message translates to:
  /// **'We use your phone number and email to send login and verification codes and, when a consent is about to expire, a renewal reminder. Delivery is handled by SMS and email providers acting on our instructions; they receive only the destination and the message needed for that delivery.'**
  String get privacyMessagesBody;

  /// No description provided for @privacyChildrenTitle.
  ///
  /// In en, this message translates to:
  /// **'Children'**
  String get privacyChildrenTitle;

  /// No description provided for @privacyChildrenBody.
  ///
  /// In en, this message translates to:
  /// **'A person under 18 should use Samba Health with a parent or guardian, who grants consent on their behalf. Contact us if a child\'s record was created without that consent.'**
  String get privacyChildrenBody;

  /// No description provided for @privacyChangesTitle.
  ///
  /// In en, this message translates to:
  /// **'Changes to this policy'**
  String get privacyChangesTitle;

  /// No description provided for @privacyChangesBody.
  ///
  /// In en, this message translates to:
  /// **'If this policy changes in a way that affects your rights, we will show a notice in the app before the change takes effect. The date at the top always shows the current version.'**
  String get privacyChangesBody;

  /// No description provided for @privacyContactTitle.
  ///
  /// In en, this message translates to:
  /// **'Contact us'**
  String get privacyContactTitle;

  /// No description provided for @privacyContactBody.
  ///
  /// In en, this message translates to:
  /// **'Questions, requests or a suspected breach: privacy@samba.health. You can also speak to the clinic that holds your care relationship.'**
  String get privacyContactBody;

  /// No description provided for @privacyClose.
  ///
  /// In en, this message translates to:
  /// **'Back to profile'**
  String get privacyClose;

  /// No description provided for @dataRightsTitle.
  ///
  /// In en, this message translates to:
  /// **'Your data'**
  String get dataRightsTitle;

  /// No description provided for @dataRightsSubtitle.
  ///
  /// In en, this message translates to:
  /// **'Download a copy or close your account'**
  String get dataRightsSubtitle;

  /// No description provided for @dataRightsIntro.
  ///
  /// In en, this message translates to:
  /// **'You can download everything Samba Health holds about you, or delete your account. Deletion removes your health record; audit lines without clinical detail may be kept where the law requires it.'**
  String get dataRightsIntro;

  /// No description provided for @dataExportTitle.
  ///
  /// In en, this message translates to:
  /// **'Download your record'**
  String get dataExportTitle;

  /// No description provided for @dataExportBody.
  ///
  /// In en, this message translates to:
  /// **'The JSON file is complete. The readable text copy is easier to open on a phone.'**
  String get dataExportBody;

  /// No description provided for @dataExportJson.
  ///
  /// In en, this message translates to:
  /// **'Download JSON'**
  String get dataExportJson;

  /// No description provided for @dataExportText.
  ///
  /// In en, this message translates to:
  /// **'Download readable text'**
  String get dataExportText;

  /// No description provided for @dataExportCopyHint.
  ///
  /// In en, this message translates to:
  /// **'On the web this downloads a file. On mobile the export is copied to your clipboard so you can paste it into Notes or an email.'**
  String get dataExportCopyHint;

  /// No description provided for @dataExportSaved.
  ///
  /// In en, this message translates to:
  /// **'Your export was downloaded.'**
  String get dataExportSaved;

  /// No description provided for @dataExportCopied.
  ///
  /// In en, this message translates to:
  /// **'Your export was copied to the clipboard. Paste it into a file or email to keep it.'**
  String get dataExportCopied;

  /// No description provided for @dataDeleteTitle.
  ///
  /// In en, this message translates to:
  /// **'Delete your account'**
  String get dataDeleteTitle;

  /// No description provided for @dataDeleteBody.
  ///
  /// In en, this message translates to:
  /// **'This permanently removes your health record, messages, appointments, prescriptions, lab results, referrals, care links, billing records and access tokens. You will be signed out. This cannot be undone.'**
  String get dataDeleteBody;

  /// No description provided for @dataDeleteHold.
  ///
  /// In en, this message translates to:
  /// **'If your account is under a legal hold, deletion is blocked until the hold is released.'**
  String get dataDeleteHold;

  /// No description provided for @dataDeleteAction.
  ///
  /// In en, this message translates to:
  /// **'Delete my account'**
  String get dataDeleteAction;

  /// No description provided for @dataDeleteConfirmLabel.
  ///
  /// In en, this message translates to:
  /// **'Type DELETE to confirm'**
  String get dataDeleteConfirmLabel;

  /// No description provided for @dataDeletePinLabel.
  ///
  /// In en, this message translates to:
  /// **'6-digit PIN'**
  String get dataDeletePinLabel;

  /// No description provided for @dataDeleteConfirmError.
  ///
  /// In en, this message translates to:
  /// **'Type DELETE exactly to continue.'**
  String get dataDeleteConfirmError;

  /// No description provided for @dataDeletePinError.
  ///
  /// In en, this message translates to:
  /// **'Enter your 6-digit PIN.'**
  String get dataDeletePinError;

  /// No description provided for @dataDeleteCancel.
  ///
  /// In en, this message translates to:
  /// **'Cancel'**
  String get dataDeleteCancel;

  /// No description provided for @dataDeleteConfirmButton.
  ///
  /// In en, this message translates to:
  /// **'Delete account'**
  String get dataDeleteConfirmButton;

  /// No description provided for @dataDeleteSuccess.
  ///
  /// In en, this message translates to:
  /// **'Your account was deleted.'**
  String get dataDeleteSuccess;

  /// No description provided for @dataWorking.
  ///
  /// In en, this message translates to:
  /// **'Working…'**
  String get dataWorking;

  /// No description provided for @genericRequestFailed.
  ///
  /// In en, this message translates to:
  /// **'Something went wrong while handling that request. Please try again.'**
  String get genericRequestFailed;

  /// No description provided for @cancel.
  ///
  /// In en, this message translates to:
  /// **'Cancel'**
  String get cancel;

  /// No description provided for @consentGrantAccess.
  ///
  /// In en, this message translates to:
  /// **'Grant access'**
  String get consentGrantAccess;

  /// No description provided for @consentShareWithDoctor.
  ///
  /// In en, this message translates to:
  /// **'Share with doctor'**
  String get consentShareWithDoctor;

  /// No description provided for @consentCardTitle.
  ///
  /// In en, this message translates to:
  /// **'Consent & share codes'**
  String get consentCardTitle;

  /// No description provided for @consentCardBody.
  ///
  /// In en, this message translates to:
  /// **'Grant access to a doctor, pharmacist or laboratory. Every consent creates a share code you can show or copy.'**
  String get consentCardBody;

  /// No description provided for @consentPhoneOnFile.
  ///
  /// In en, this message translates to:
  /// **'Your phone on file: {phone}'**
  String consentPhoneOnFile(String phone);

  /// No description provided for @consentQuickShare.
  ///
  /// In en, this message translates to:
  /// **'Quick share with doctor'**
  String get consentQuickShare;

  /// No description provided for @consentEmpty.
  ///
  /// In en, this message translates to:
  /// **'No active consents yet. Tap Grant access to choose a provider role, or Quick share with doctor for a clinic code.'**
  String get consentEmpty;

  /// No description provided for @consentActive.
  ///
  /// In en, this message translates to:
  /// **'Active consents'**
  String get consentActive;

  /// No description provided for @consentAccessLog.
  ///
  /// In en, this message translates to:
  /// **'Access log'**
  String get consentAccessLog;

  /// No description provided for @consentLogEmpty.
  ///
  /// In en, this message translates to:
  /// **'Access events will appear here when a clinician uses your code.'**
  String get consentLogEmpty;

  /// No description provided for @consentStatusActive.
  ///
  /// In en, this message translates to:
  /// **'Active'**
  String get consentStatusActive;

  /// No description provided for @consentStatusExpired.
  ///
  /// In en, this message translates to:
  /// **'Expired'**
  String get consentStatusExpired;

  /// No description provided for @consentStatusRevoked.
  ///
  /// In en, this message translates to:
  /// **'Revoked'**
  String get consentStatusRevoked;

  /// No description provided for @consentValidUntil.
  ///
  /// In en, this message translates to:
  /// **'Valid until {date}'**
  String consentValidUntil(String date);

  /// No description provided for @consentShareCodeLabel.
  ///
  /// In en, this message translates to:
  /// **'SHARE CODE'**
  String get consentShareCodeLabel;

  /// No description provided for @consentShowCode.
  ///
  /// In en, this message translates to:
  /// **'Show QR / share code'**
  String get consentShowCode;

  /// No description provided for @consentCopyCode.
  ///
  /// In en, this message translates to:
  /// **'Copy share code'**
  String get consentCopyCode;

  /// No description provided for @consentCopied.
  ///
  /// In en, this message translates to:
  /// **'Copied: {code}'**
  String consentCopied(String code);

  /// No description provided for @consentRevokeTitle.
  ///
  /// In en, this message translates to:
  /// **'Revoke access for {name}?'**
  String consentRevokeTitle(String name);

  /// No description provided for @consentRevokeBody.
  ///
  /// In en, this message translates to:
  /// **'{name} will lose access to your health record immediately. You can grant access again later.'**
  String consentRevokeBody(String name);

  /// No description provided for @consentKeepAccess.
  ///
  /// In en, this message translates to:
  /// **'Keep access'**
  String get consentKeepAccess;

  /// No description provided for @consentRevoke.
  ///
  /// In en, this message translates to:
  /// **'Revoke'**
  String get consentRevoke;

  /// No description provided for @consentRevokeAccess.
  ///
  /// In en, this message translates to:
  /// **'Revoke access'**
  String get consentRevokeAccess;

  /// No description provided for @consentRenew.
  ///
  /// In en, this message translates to:
  /// **'Renew for 90 days'**
  String get consentRenew;

  /// No description provided for @consentQueued.
  ///
  /// In en, this message translates to:
  /// **'Queued'**
  String get consentQueued;

  /// No description provided for @consentGrantTitle.
  ///
  /// In en, this message translates to:
  /// **'Grant access'**
  String get consentGrantTitle;

  /// No description provided for @consentGrantIntro.
  ///
  /// In en, this message translates to:
  /// **'Choose who can open your wallet, for how long, and for what scope.'**
  String get consentGrantIntro;

  /// No description provided for @consentProviderName.
  ///
  /// In en, this message translates to:
  /// **'Provider name'**
  String get consentProviderName;

  /// No description provided for @consentRole.
  ///
  /// In en, this message translates to:
  /// **'Role'**
  String get consentRole;

  /// No description provided for @consentDuration.
  ///
  /// In en, this message translates to:
  /// **'Duration'**
  String get consentDuration;

  /// No description provided for @consentDays.
  ///
  /// In en, this message translates to:
  /// **'{count} days'**
  String consentDays(int count);

  /// No description provided for @consentScope.
  ///
  /// In en, this message translates to:
  /// **'Scope'**
  String get consentScope;

  /// No description provided for @consentCreating.
  ///
  /// In en, this message translates to:
  /// **'Creating consent…'**
  String get consentCreating;

  /// No description provided for @consentGenerate.
  ///
  /// In en, this message translates to:
  /// **'Generate access code'**
  String get consentGenerate;

  /// No description provided for @roleDoctor.
  ///
  /// In en, this message translates to:
  /// **'Doctor'**
  String get roleDoctor;

  /// No description provided for @rolePharmacist.
  ///
  /// In en, this message translates to:
  /// **'Pharmacist'**
  String get rolePharmacist;

  /// No description provided for @roleLaboratory.
  ///
  /// In en, this message translates to:
  /// **'Laboratory'**
  String get roleLaboratory;

  /// No description provided for @roleProvider.
  ///
  /// In en, this message translates to:
  /// **'Provider'**
  String get roleProvider;

  /// No description provided for @shareTitleDoctor.
  ///
  /// In en, this message translates to:
  /// **'Share this with your doctor'**
  String get shareTitleDoctor;

  /// No description provided for @shareTitlePharmacist.
  ///
  /// In en, this message translates to:
  /// **'Share this with your pharmacist'**
  String get shareTitlePharmacist;

  /// No description provided for @shareTitleLaboratory.
  ///
  /// In en, this message translates to:
  /// **'Share this with the laboratory'**
  String get shareTitleLaboratory;

  /// No description provided for @shareTitleProvider.
  ///
  /// In en, this message translates to:
  /// **'Share this with your provider'**
  String get shareTitleProvider;

  /// No description provided for @shareAccessLine.
  ///
  /// In en, this message translates to:
  /// **'{role} access · {name}'**
  String shareAccessLine(String role, String name);

  /// No description provided for @sharePhone.
  ///
  /// In en, this message translates to:
  /// **'Phone: {phone}'**
  String sharePhone(String phone);

  /// No description provided for @shareHintDoctor.
  ///
  /// In en, this message translates to:
  /// **'Your doctor pastes this code in the provider portal to link your wallet.'**
  String get shareHintDoctor;

  /// No description provided for @shareHintPharmacist.
  ///
  /// In en, this message translates to:
  /// **'Your pharmacist pastes this code to open your prescription.'**
  String get shareHintPharmacist;

  /// No description provided for @shareHintLaboratory.
  ///
  /// In en, this message translates to:
  /// **'The laboratory pastes this code to open your lab request.'**
  String get shareHintLaboratory;

  /// No description provided for @shareHintProvider.
  ///
  /// In en, this message translates to:
  /// **'Your provider pastes this code to open the access you granted.'**
  String get shareHintProvider;

  /// No description provided for @shareDone.
  ///
  /// In en, this message translates to:
  /// **'Done'**
  String get shareDone;

  /// No description provided for @profileEditTitle.
  ///
  /// In en, this message translates to:
  /// **'Edit profile'**
  String get profileEditTitle;

  /// No description provided for @profileEditSubtitle.
  ///
  /// In en, this message translates to:
  /// **'Update your name, details and profile picture.'**
  String get profileEditSubtitle;

  /// No description provided for @profileChangePhoto.
  ///
  /// In en, this message translates to:
  /// **'Change photo'**
  String get profileChangePhoto;

  /// No description provided for @profileRemovePhoto.
  ///
  /// In en, this message translates to:
  /// **'Remove photo'**
  String get profileRemovePhoto;

  /// No description provided for @profilePhotoTooLarge.
  ///
  /// In en, this message translates to:
  /// **'Choose a photo under 900 KB.'**
  String get profilePhotoTooLarge;

  /// No description provided for @profileFullName.
  ///
  /// In en, this message translates to:
  /// **'Full name'**
  String get profileFullName;

  /// No description provided for @profilePhoneLocked.
  ///
  /// In en, this message translates to:
  /// **'Phone is your sign-in id and cannot change here.'**
  String get profilePhoneLocked;

  /// No description provided for @profileSelectBirthDate.
  ///
  /// In en, this message translates to:
  /// **'Select date of birth'**
  String get profileSelectBirthDate;

  /// No description provided for @profileUsername.
  ///
  /// In en, this message translates to:
  /// **'Username'**
  String get profileUsername;

  /// No description provided for @profileEmail.
  ///
  /// In en, this message translates to:
  /// **'Email'**
  String get profileEmail;

  /// No description provided for @profileKnownAllergies.
  ///
  /// In en, this message translates to:
  /// **'Known allergies'**
  String get profileKnownAllergies;

  /// No description provided for @profileAllergiesHint.
  ///
  /// In en, this message translates to:
  /// **'Penicillin, peanuts'**
  String get profileAllergiesHint;

  /// No description provided for @profileChronicConditions.
  ///
  /// In en, this message translates to:
  /// **'Chronic conditions'**
  String get profileChronicConditions;

  /// No description provided for @profileConditionsHint.
  ///
  /// In en, this message translates to:
  /// **'Hypertension'**
  String get profileConditionsHint;

  /// No description provided for @profileEmergencyContactName.
  ///
  /// In en, this message translates to:
  /// **'Emergency contact name'**
  String get profileEmergencyContactName;

  /// No description provided for @profileSave.
  ///
  /// In en, this message translates to:
  /// **'Save profile'**
  String get profileSave;

  /// No description provided for @profileSaving.
  ///
  /// In en, this message translates to:
  /// **'Saving…'**
  String get profileSaving;

  /// No description provided for @profileSaved.
  ///
  /// In en, this message translates to:
  /// **'Profile saved.'**
  String get profileSaved;

  /// No description provided for @profileSavedOffline.
  ///
  /// In en, this message translates to:
  /// **'Profile saved offline. It will sync when the API is reachable.'**
  String get profileSavedOffline;

  /// No description provided for @profileEnterFullName.
  ///
  /// In en, this message translates to:
  /// **'Enter your full name.'**
  String get profileEnterFullName;

  /// No description provided for @profileEnterCity.
  ///
  /// In en, this message translates to:
  /// **'Enter your city.'**
  String get profileEnterCity;

  /// No description provided for @profileSelectBirthDateError.
  ///
  /// In en, this message translates to:
  /// **'Select your date of birth.'**
  String get profileSelectBirthDateError;

  /// No description provided for @profileEmergencyPhoneLogin.
  ///
  /// In en, this message translates to:
  /// **'Emergency phone (login codes)'**
  String get profileEmergencyPhoneLogin;

  /// No description provided for @profileNotSet.
  ///
  /// In en, this message translates to:
  /// **'Not set'**
  String get profileNotSet;

  /// No description provided for @connectTitle.
  ///
  /// In en, this message translates to:
  /// **'Connect mobile and web'**
  String get connectTitle;

  /// No description provided for @connectBody.
  ///
  /// In en, this message translates to:
  /// **'Phone and browser must use the same server URL. It must start with https://.'**
  String get connectBody;

  /// No description provided for @connectApiBase.
  ///
  /// In en, this message translates to:
  /// **'API base URL'**
  String get connectApiBase;

  /// No description provided for @connectUseSite.
  ///
  /// In en, this message translates to:
  /// **'Use this site'**
  String get connectUseSite;

  /// No description provided for @connectProduction.
  ///
  /// In en, this message translates to:
  /// **'Production'**
  String get connectProduction;

  /// No description provided for @connectSaveSync.
  ///
  /// In en, this message translates to:
  /// **'Save and sync'**
  String get connectSaveSync;

  /// No description provided for @connectHttpsOnly.
  ///
  /// In en, this message translates to:
  /// **'Only HTTPS URLs are allowed for security.'**
  String get connectHttpsOnly;

  /// No description provided for @connectApiSet.
  ///
  /// In en, this message translates to:
  /// **'API set to {url}'**
  String connectApiSet(String url);

  /// No description provided for @loginIdentifierLabel.
  ///
  /// In en, this message translates to:
  /// **'Username or email'**
  String get loginIdentifierLabel;

  /// No description provided for @loginIdentifierHint.
  ///
  /// In en, this message translates to:
  /// **'username, email, phone, or Samba ID'**
  String get loginIdentifierHint;

  /// No description provided for @loginSubtitle.
  ///
  /// In en, this message translates to:
  /// **'Sign in with username or email. We send a 6-digit code to your emergency number, or you can use your PIN.'**
  String get loginSubtitle;

  /// No description provided for @loginErrorIdentifier.
  ///
  /// In en, this message translates to:
  /// **'Enter your username, email, phone, or Samba ID.'**
  String get loginErrorIdentifier;

  /// No description provided for @loginErrorCode.
  ///
  /// In en, this message translates to:
  /// **'Enter the 6-digit code.'**
  String get loginErrorCode;

  /// No description provided for @loginErrorPin.
  ///
  /// In en, this message translates to:
  /// **'Enter your 6-digit PIN.'**
  String get loginErrorPin;

  /// No description provided for @loginErrorNewPin.
  ///
  /// In en, this message translates to:
  /// **'Choose a new 6-digit PIN.'**
  String get loginErrorNewPin;

  /// No description provided for @loginErrorPinMismatch.
  ///
  /// In en, this message translates to:
  /// **'PIN codes do not match.'**
  String get loginErrorPinMismatch;

  /// No description provided for @loginErrorNewPinHint.
  ///
  /// In en, this message translates to:
  /// **'Choose a new 6-digit PIN. Codes expire in 10 minutes and allow 5 attempts.'**
  String get loginErrorNewPinHint;

  /// No description provided for @loginResetTitle.
  ///
  /// In en, this message translates to:
  /// **'Reset your PIN'**
  String get loginResetTitle;

  /// No description provided for @loginOtpTitle.
  ///
  /// In en, this message translates to:
  /// **'Enter verification code'**
  String get loginOtpTitle;

  /// No description provided for @loginOtpSubtitle.
  ///
  /// In en, this message translates to:
  /// **'Enter the 6-digit code.'**
  String get loginOtpSubtitle;

  /// No description provided for @loginCodeSent.
  ///
  /// In en, this message translates to:
  /// **'We sent a 6-digit code to {dest}. Codes expire in 10 minutes and allow 5 attempts.'**
  String loginCodeSent(String dest);

  /// No description provided for @loginCodeSentEmergency.
  ///
  /// In en, this message translates to:
  /// **'We sent a 6-digit code to your emergency number ({dest}). Codes expire in 10 minutes and allow 5 attempts.'**
  String loginCodeSentEmergency(String dest);

  /// No description provided for @loginCodeSentDev.
  ///
  /// In en, this message translates to:
  /// **'Code sent to {dest}. Dev code: {code}'**
  String loginCodeSentDev(String dest, String code);

  /// No description provided for @loginCodeSentEmergencyDev.
  ///
  /// In en, this message translates to:
  /// **'Code sent to emergency number {dest}. Dev code: {code}'**
  String loginCodeSentEmergencyDev(String dest, String code);

  /// No description provided for @loginPinTitle.
  ///
  /// In en, this message translates to:
  /// **'Enter your PIN'**
  String get loginPinTitle;

  /// No description provided for @loginPinSubtitle.
  ///
  /// In en, this message translates to:
  /// **'Use the 6-digit PIN for {identifier}.'**
  String loginPinSubtitle(String identifier);

  /// No description provided for @loginNewPinTitle.
  ///
  /// In en, this message translates to:
  /// **'Choose a new PIN'**
  String get loginNewPinTitle;

  /// No description provided for @loginNewPinSubtitle.
  ///
  /// In en, this message translates to:
  /// **'Set a new 6-digit PIN after verifying your identity. This signs you in.'**
  String get loginNewPinSubtitle;

  /// No description provided for @loginSendCode.
  ///
  /// In en, this message translates to:
  /// **'Send 6-digit code'**
  String get loginSendCode;

  /// No description provided for @loginSending.
  ///
  /// In en, this message translates to:
  /// **'Sending…'**
  String get loginSending;

  /// No description provided for @loginUsePin.
  ///
  /// In en, this message translates to:
  /// **'Use PIN instead'**
  String get loginUsePin;

  /// No description provided for @loginForgotPin.
  ///
  /// In en, this message translates to:
  /// **'Forgot password?'**
  String get loginForgotPin;

  /// No description provided for @loginSendCodeButton.
  ///
  /// In en, this message translates to:
  /// **'Sign in'**
  String get loginSendCodeButton;

  /// No description provided for @loginVerifyContinue.
  ///
  /// In en, this message translates to:
  /// **'Verify and continue'**
  String get loginVerifyContinue;

  /// No description provided for @loginChecking.
  ///
  /// In en, this message translates to:
  /// **'Checking…'**
  String get loginChecking;

  /// No description provided for @loginResend.
  ///
  /// In en, this message translates to:
  /// **'Resend code'**
  String get loginResend;

  /// No description provided for @loginBack.
  ///
  /// In en, this message translates to:
  /// **'Back'**
  String get loginBack;

  /// No description provided for @loginPinLabel.
  ///
  /// In en, this message translates to:
  /// **'6-digit PIN'**
  String get loginPinLabel;

  /// No description provided for @loginSignInWithPin.
  ///
  /// In en, this message translates to:
  /// **'Sign in with PIN'**
  String get loginSignInWithPin;

  /// No description provided for @loginSigningIn.
  ///
  /// In en, this message translates to:
  /// **'Signing in…'**
  String get loginSigningIn;

  /// No description provided for @loginSendVerificationCode.
  ///
  /// In en, this message translates to:
  /// **'Send verification code'**
  String get loginSendVerificationCode;

  /// No description provided for @loginBackToCode.
  ///
  /// In en, this message translates to:
  /// **'Back to code sign-in'**
  String get loginBackToCode;

  /// No description provided for @loginNewPinLabel.
  ///
  /// In en, this message translates to:
  /// **'New 6-digit PIN'**
  String get loginNewPinLabel;

  /// No description provided for @loginConfirmNewPinLabel.
  ///
  /// In en, this message translates to:
  /// **'Confirm new PIN'**
  String get loginConfirmNewPinLabel;

  /// No description provided for @loginSaving.
  ///
  /// In en, this message translates to:
  /// **'Saving…'**
  String get loginSaving;

  /// No description provided for @loginSavePin.
  ///
  /// In en, this message translates to:
  /// **'Save PIN and sign in'**
  String get loginSavePin;

  /// No description provided for @loginCreateWallet.
  ///
  /// In en, this message translates to:
  /// **'Create a new wallet'**
  String get loginCreateWallet;

  /// No description provided for @noAppointmentScheduled.
  ///
  /// In en, this message translates to:
  /// **'No appointment scheduled'**
  String get noAppointmentScheduled;

  /// No description provided for @appointmentDeclined.
  ///
  /// In en, this message translates to:
  /// **'Declined'**
  String get appointmentDeclined;

  /// No description provided for @declineReasonLine.
  ///
  /// In en, this message translates to:
  /// **'Reason: {reason}'**
  String declineReasonLine(String reason);

  /// No description provided for @negotiatingAvailability.
  ///
  /// In en, this message translates to:
  /// **'Negotiating availability'**
  String get negotiatingAvailability;

  /// No description provided for @preferredTimeAwaiting.
  ///
  /// In en, this message translates to:
  /// **'Preferred time awaiting agreement in Messages'**
  String get preferredTimeAwaiting;

  /// No description provided for @waitingForDoctor.
  ///
  /// In en, this message translates to:
  /// **'Waiting for the doctor to validate this slot'**
  String get waitingForDoctor;

  /// No description provided for @continueInMessages.
  ///
  /// In en, this message translates to:
  /// **'Continue in Messages'**
  String get continueInMessages;

  /// No description provided for @continueNegotiating.
  ///
  /// In en, this message translates to:
  /// **'Continue negotiating in Messages'**
  String get continueNegotiating;

  /// No description provided for @recordKindVisit.
  ///
  /// In en, this message translates to:
  /// **'Visit'**
  String get recordKindVisit;

  /// No description provided for @recordKindMedication.
  ///
  /// In en, this message translates to:
  /// **'Medication'**
  String get recordKindMedication;

  /// No description provided for @recordKindLab.
  ///
  /// In en, this message translates to:
  /// **'Lab'**
  String get recordKindLab;

  /// No description provided for @recordKindRadiology.
  ///
  /// In en, this message translates to:
  /// **'Radiology'**
  String get recordKindRadiology;

  /// No description provided for @recordKindVaccine.
  ///
  /// In en, this message translates to:
  /// **'Vaccine'**
  String get recordKindVaccine;

  /// No description provided for @offlinePending.
  ///
  /// In en, this message translates to:
  /// **'Offline. {count} action(s) waiting to sync.'**
  String offlinePending(int count);

  /// No description provided for @offlineLocal.
  ///
  /// In en, this message translates to:
  /// **'Offline. Records stay on this device.'**
  String get offlineLocal;

  /// No description provided for @liveSyncing.
  ///
  /// In en, this message translates to:
  /// **'Live with Samba Health. Syncing {count} action(s).'**
  String liveSyncing(int count);

  /// No description provided for @liveRefresh.
  ///
  /// In en, this message translates to:
  /// **'Live with Samba Health. Pull down to refresh.'**
  String get liveRefresh;

  /// No description provided for @apiPending.
  ///
  /// In en, this message translates to:
  /// **'API unreachable. {count} action(s) kept on this device.'**
  String apiPending(int count);

  /// No description provided for @apiCached.
  ///
  /// In en, this message translates to:
  /// **'API unreachable. Showing the cached record.'**
  String get apiCached;
}

class _AppLocalizationsDelegate
    extends LocalizationsDelegate<AppLocalizations> {
  const _AppLocalizationsDelegate();

  @override
  Future<AppLocalizations> load(Locale locale) {
    return SynchronousFuture<AppLocalizations>(lookupAppLocalizations(locale));
  }

  @override
  bool isSupported(Locale locale) =>
      <String>['en', 'fr'].contains(locale.languageCode);

  @override
  bool shouldReload(_AppLocalizationsDelegate old) => false;
}

AppLocalizations lookupAppLocalizations(Locale locale) {
  // Lookup logic when only language code is specified.
  switch (locale.languageCode) {
    case 'en':
      return AppLocalizationsEn();
    case 'fr':
      return AppLocalizationsFr();
  }

  throw FlutterError(
    'AppLocalizations.delegate failed to load unsupported locale "$locale". This is likely '
    'an issue with the localizations generation tool. Please file an issue '
    'on GitHub with a reproducible sample app and the gen-l10n configuration '
    'that was used.',
  );
}
