import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:google_fonts/google_fonts.dart';
import 'package:intl/intl.dart';

import '../../core/l10n/l10n_ext.dart';
import '../../core/state/session.dart';
import '../../core/theme/app_colors.dart';
import '../../core/widgets/motion.dart';
import '../../core/widgets/widgets.dart';
import '../../data/models/models.dart';
import '../auth/verify_sheet.dart';

class WalletScreen extends ConsumerWidget {
  const WalletScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = context.l10n;
    final patient = ref.watch(patientProvider);
    final session = ref.watch(sessionProvider);
    final wallet = ref.watch(walletProvider);
    final offline = session.offline;
    final pending = wallet.queue.length;
    final records = wallet.records;
    final visit = records.where((item) => item.kind == RecordKind.visit).firstOrNull ??
        records.firstOrNull;
    final slot = wallet.appointment;
    final nextLab = nextUpcomingLabBooking(wallet.labBookings);
    final firstName = patient.fullName.trim();

    return Scaffold(
      body: SambaBackground(
        child: SafeArea(
          bottom: false,
          child: RefreshIndicator(
            color: AppColors.forest,
            backgroundColor: AppColors.cream,
            onRefresh: () => ref.read(walletProvider.notifier).refreshFromApi(),
            child: ListView(
              physics: const AlwaysScrollableScrollPhysics(),
              padding: const EdgeInsets.fromLTRB(20, 10, 20, 110),
              children: [
                FadeSlideIn(
                  child: _Header(
                    firstName: firstName,
                    sambaId: patient.sambaId,
                    offline: offline,
                    live: wallet.apiReachable,
                    photoUrl: patient.photoUrl,
                    apiBaseUrl: wallet.apiBaseUrl,
                    onToggle: () =>
                        ref.read(sessionProvider.notifier).toggleOffline(),
                    onNotifications: () => context.go('/messages'),
                  ),
                ),
                const SizedBox(height: 14),
                FadeSlideIn(
                  order: 1,
                  child: OfflineBanner(
                    offline: offline,
                    pending: pending,
                    live: wallet.apiReachable,
                  ),
                ),
                if (!wallet.verification.phoneVerified &&
                    !wallet.verification.emailVerified &&
                    (wallet.verification.canVerifyPhone ||
                        wallet.verification.canVerifyEmail)) ...[
                  const SizedBox(height: 18),
                  FadeSlideIn(
                    order: 1,
                    child: VerificationBanner(
                      title: l10n.verifyBannerTitle,
                      body: l10n.verifyBannerBody,
                      actionLabel: l10n.verifyAction,
                      required: wallet.verification.required,
                      onTap: () => showVerificationSheet(
                        context,
                        ref,
                        channel: wallet.verification.canVerifyPhone ? 'phone' : 'email',
                      ).then((verified) {
                        if (verified) {
                          ref.read(walletProvider.notifier).refreshFromApi();
                        }
                      }),
                    ),
                  ),
                ],
                const SizedBox(height: 18),
                FadeSlideIn(order: 2, child: _PulseCard(records: records)),
                const SizedBox(height: 14),
                FadeSlideIn(order: 3, child: _SummaryCard(patient: patient)),
                const SizedBox(height: 14),
                FadeSlideIn(
                  order: 4,
                  child: _AppointmentCard(
                    slot: slot,
                    onBook: () => context.push('/wallet/book'),
                    onOpenMessages: () {
                      final phoneDigits = ref
                          .read(sessionProvider)
                          .phone
                          .replaceAll(RegExp(r'\D'), '');
                      final threadId = slot.threadId.isNotEmpty
                          ? slot.threadId
                          : (slot.clinicianId.isNotEmpty && phoneDigits.isNotEmpty
                              ? 'th-$phoneDigits-${slot.clinicianId}'
                              : '');
                      if (threadId.isNotEmpty) {
                        context.go('/messages/${Uri.encodeComponent(threadId)}');
                      } else {
                        context.go('/messages');
                      }
                    },
                  ),
                ),
                if (nextLab != null) ...[
                  const SizedBox(height: 14),
                  FadeSlideIn(
                    order: 4,
                    child: _LabVisitCard(
                      booking: nextLab,
                      onOpen: () => context.push('/labs'),
                    ),
                  ),
                ],
                const SizedBox(height: 22),
                FadeSlideIn(
                  order: 5,
                  child: SectionLabel(l10n.sectionYourCare),
                ),
                const SizedBox(height: 10),
                FadeSlideIn(
                  order: 6,
                  child: _CareEcosystemGrid(
                    reminders: wallet.reminders.length,
                    onVisits: () => context.go('/visits'),
                    onMeds: () => context.go('/medications'),
                    onResults: () => context.push('/results'),
                    onCareTeam: () => context.push('/care-team'),
                    onFindCare: () => context.push('/find-care'),
                    onBilling: () => context.push('/billing'),
                  ),
                ),
                if (wallet.reminders.isNotEmpty) ...[
                  const SizedBox(height: 18),
                  FadeSlideIn(
                    order: 7,
                    child: SectionLabel(l10n.sectionReminders),
                  ),
                  const SizedBox(height: 8),
                  FadeSlideIn(
                    order: 8,
                    child: SambaCard(
                      child: Column(
                        children: [
                          for (var i = 0; i < wallet.reminders.take(3).length; i++) ...[
                            if (i > 0) const Divider(height: 18),
                            Builder(
                              builder: (context) {
                                final reminder = wallet.reminders[i];
                                return ListTile(
                                  contentPadding: EdgeInsets.zero,
                                  leading: Icon(
                                    reminder.kind == 'appointment'
                                        ? Icons.event_rounded
                                        : reminder.kind == 'medication'
                                            ? Icons.medication_rounded
                                            : reminder.kind == 'lab'
                                                ? Icons.biotech_rounded
                                                : Icons.alarm_rounded,
                                    color: AppColors.forest,
                                  ),
                                  title: Text(
                                    reminder.title,
                                    style: GoogleFonts.manrope(
                                      fontWeight: FontWeight.w800,
                                    ),
                                  ),
                                  subtitle: Text(reminder.body),
                                  onTap: () {
                                    final route = reminder.route;
                                    if (route.isEmpty) return;
                                    if (route.startsWith('/visits') ||
                                        route.startsWith('/medications') ||
                                        route.startsWith('/messages')) {
                                      context.go(route);
                                    } else {
                                      context.push(route);
                                    }
                                  },
                                );
                              },
                            ),
                          ],
                        ],
                      ),
                    ),
                  ),
                ],
                const SizedBox(height: 22),
                FadeSlideIn(
                  order: 9,
                  child: SectionLabel(l10n.sectionLatestVisit),
                ),
                const SizedBox(height: 10),
                FadeSlideIn(
                  order: 10,
                  child: visit == null
                      ? SambaCard(
                          child: Text(
                            l10n.noVisitYet,
                            style: GoogleFonts.manrope(color: AppColors.muted),
                          ),
                        )
                      : _VisitPreview(
                          event: visit,
                          onOpen: () => context.push('/records/${visit.id}'),
                        ),
                ),
                const SizedBox(height: 22),
                FadeSlideIn(
                  order: 11,
                  child: SectionLabel(l10n.sectionQuickActions),
                ),
                const SizedBox(height: 10),
                FadeSlideIn(
                  order: 12,
                  child: Row(
                    children: [
                      Expanded(
                        child: _QuickAction(
                          icon: Icons.qr_code_2_rounded,
                          label: l10n.shareCode,
                          tint: AppColors.mintSoft,
                          color: AppColors.forest,
                          onTap: () => context.push('/consent'),
                        ),
                      ),
                      const SizedBox(width: 10),
                      Expanded(
                        child: _QuickAction(
                          icon: Icons.auto_awesome_rounded,
                          label: l10n.askCompanion,
                          tint: AppColors.infoSoft,
                          color: AppColors.info,
                          onTap: () => context.push('/companion'),
                        ),
                      ),
                      const SizedBox(width: 10),
                      Expanded(
                        child: _QuickAction(
                          icon: Icons.grid_view_rounded,
                          label: 'Menu',
                          tint: AppColors.claySoft,
                          color: AppColors.clay,
                          onTap: () => context.go('/menu'),
                        ),
                      ),
                    ],
                  ),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

class _CareEcosystemGrid extends StatelessWidget {
  const _CareEcosystemGrid({
    required this.reminders,
    required this.onVisits,
    required this.onMeds,
    required this.onResults,
    required this.onCareTeam,
    required this.onFindCare,
    required this.onBilling,
  });

  final int reminders;
  final VoidCallback onVisits;
  final VoidCallback onMeds;
  final VoidCallback onResults;
  final VoidCallback onCareTeam;
  final VoidCallback onFindCare;
  final VoidCallback onBilling;

  @override
  Widget build(BuildContext context) {
    final l10n = context.l10n;
    final tiles = [
      (
        Icons.event_available_rounded,
        l10n.hubVisits,
        onVisits,
        AppColors.mintSoft,
        AppColors.forestDeep,
      ),
      (
        Icons.medication_rounded,
        l10n.hubMeds,
        onMeds,
        AppColors.infoSoft,
        AppColors.forestDeep,
      ),
      (
        Icons.biotech_rounded,
        l10n.hubResults,
        onResults,
        AppColors.claySoft,
        AppColors.leaf,
      ),
      (
        Icons.groups_2_rounded,
        l10n.hubCareTeam,
        onCareTeam,
        AppColors.mintSoft,
        AppColors.forestDeep,
      ),
      (
        Icons.local_hospital_rounded,
        l10n.hubFindCare,
        onFindCare,
        AppColors.goldSoft,
        AppColors.goldDeep,
      ),
      (
        Icons.account_balance_wallet_rounded,
        l10n.hubBilling,
        onBilling,
        AppColors.goldSoft,
        AppColors.goldDeep,
      ),
    ];
    return SambaCard(
      padding: const EdgeInsets.all(12),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            reminders > 0
                ? l10n.careHubsReminders(reminders)
                : l10n.careHubsTitle,
            style: GoogleFonts.manrope(
              fontWeight: FontWeight.w800,
              color: AppColors.ink,
              fontSize: 12.5,
            ),
          ),
          const SizedBox(height: 12),
          GridView.count(
            shrinkWrap: true,
            physics: const NeverScrollableScrollPhysics(),
            crossAxisCount: 3,
            mainAxisSpacing: 10,
            crossAxisSpacing: 10,
            childAspectRatio: 1.0,
            children: [
              for (final tile in tiles)
                Material(
                  color: tile.$4,
                  borderRadius: BorderRadius.circular(18),
                  child: InkWell(
                    borderRadius: BorderRadius.circular(18),
                    onTap: tile.$3,
                    child: Padding(
                      padding: const EdgeInsets.symmetric(
                        horizontal: 8,
                        vertical: 10,
                      ),
                      child: Column(
                        mainAxisAlignment: MainAxisAlignment.center,
                        children: [
                          Icon(tile.$1, color: tile.$5, size: 26),
                          const SizedBox(height: 8),
                          Text(
                            tile.$2,
                            textAlign: TextAlign.center,
                            maxLines: 2,
                            overflow: TextOverflow.ellipsis,
                            style: GoogleFonts.manrope(
                              fontWeight: FontWeight.w800,
                              fontSize: 12,
                              height: 1.15,
                              color: tile.$5,
                            ),
                          ),
                        ],
                      ),
                    ),
                  ),
                ),
            ],
          ),
        ],
      ),
    );
  }
}

class _Header extends StatelessWidget {
  const _Header({
    required this.firstName,
    required this.sambaId,
    required this.offline,
    required this.live,
    required this.onToggle,
    this.photoUrl = '',
    this.apiBaseUrl = '',
    this.unreadNotifications = 0,
    this.onNotifications,
  });

  final String firstName;
  final String sambaId;
  final bool offline;
  final bool live;
  final VoidCallback onToggle;
  final String photoUrl;
  final String apiBaseUrl;
  final int unreadNotifications;
  final VoidCallback? onNotifications;

  @override
  Widget build(BuildContext context) {
    final l10n = context.l10n;
    return PatternPanel(
      padding: const EdgeInsets.fromLTRB(20, 20, 16, 22),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              PatientAvatar(
                size: 60,
                photoUrl: photoUrl,
                apiBaseUrl: apiBaseUrl,
              ),
              const SizedBox(width: 14),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      l10n.helloNamed(firstName),
                      style: GoogleFonts.fraunces(
                        color: Colors.white,
                        fontSize: 26,
                        fontWeight: FontWeight.w600,
                        letterSpacing: -0.4,
                        height: 1.15,
                      ),
                    ),
                    const SizedBox(height: 4),
                    Text(
                      DateFormat(
                        'EEEE d MMMM yyyy',
                        Localizations.localeOf(context).toString(),
                      ).format(toDoualaTime(DateTime.now())),
                      style: GoogleFonts.manrope(
                        color: Colors.white.withValues(alpha: 0.85),
                        fontWeight: FontWeight.w600,
                        fontSize: 13,
                      ),
                    ),
                    const SizedBox(height: 6),
                    Row(
                      children: [
                        LiveDot(live: !offline && live),
                        const SizedBox(width: 6),
                        Flexible(
                          child: Text(
                            sambaId,
                            overflow: TextOverflow.ellipsis,
                            style: GoogleFonts.manrope(
                              color: AppColors.mint,
                              fontWeight: FontWeight.w700,
                              fontSize: 12.5,
                              letterSpacing: 0.3,
                            ),
                          ),
                        ),
                      ],
                    ),
                  ],
                ),
              ),
              Column(
                children: [
                  Stack(
                    clipBehavior: Clip.none,
                    children: [
                      IconButton(
                        tooltip: l10n.navInbox,
                        onPressed: onNotifications,
                        style: IconButton.styleFrom(
                          backgroundColor: Colors.white.withValues(alpha: 0.15),
                          minimumSize: const Size(42, 42),
                        ),
                        icon: const Icon(
                          Icons.notifications_rounded,
                          color: Colors.white,
                          size: 20,
                        ),
                      ),
                      if (unreadNotifications > 0)
                        Positioned(
                          right: 4,
                          top: 2,
                          child: Container(
                            padding: const EdgeInsets.all(4),
                            decoration: const BoxDecoration(
                              color: AppColors.danger,
                              shape: BoxShape.circle,
                            ),
                            constraints: const BoxConstraints(minWidth: 18, minHeight: 18),
                            child: Text(
                              unreadNotifications > 9 ? '9+' : '$unreadNotifications',
                              textAlign: TextAlign.center,
                              style: GoogleFonts.manrope(
                                color: Colors.white,
                                fontSize: 10,
                                fontWeight: FontWeight.w800,
                              ),
                            ),
                          ),
                        ),
                    ],
                  ),
                  const SizedBox(height: 4),
                  IconButton(
                    tooltip: offline ? l10n.goOnline : l10n.goOffline,
                    onPressed: onToggle,
                    style: IconButton.styleFrom(
                      backgroundColor: Colors.white.withValues(alpha: 0.15),
                      minimumSize: const Size(42, 42),
                    ),
                    icon: AnimatedSwitcher(
                      duration: const Duration(milliseconds: 240),
                      child: Icon(
                        offline ? Icons.wifi_off_rounded : Icons.wifi_rounded,
                        key: ValueKey(offline),
                        color: Colors.white,
                        size: 20,
                      ),
                    ),
                  ),
                ],
              ),
            ],
          ),
          const SizedBox(height: 16),
          const SambaQuote(),
        ],
      ),
    );
  }
}

class _SummaryCard extends StatelessWidget {
  const _SummaryCard({required this.patient});

  final PatientProfile patient;

  String _numLabel(double? value, String unit) {
    if (value == null) return '';
    final text = value == value.roundToDouble()
        ? '${value.round()}'
        : value.toString();
    return '$text $unit';
  }

  @override
  Widget build(BuildContext context) {
    final l10n = context.l10n;
    return SambaCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              const IconTile(
                icon: Icons.favorite_rounded,
                tint: AppColors.dangerSoft,
                color: AppColors.danger,
                size: 38,
              ),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      l10n.healthSummary,
                      style: GoogleFonts.fraunces(
                        fontSize: 20,
                        fontWeight: FontWeight.w600,
                        color: AppColors.ink,
                      ),
                    ),
                    Text(
                      l10n.healthSummaryHint,
                      style: GoogleFonts.manrope(
                        color: AppColors.muted,
                        fontSize: 12.5,
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                  ],
                ),
              ),
            ],
          ),
          const SizedBox(height: 16),
          Wrap(
            spacing: 8,
            runSpacing: 8,
            children: [
              _SensitiveChip(
                icon: Icons.water_drop_rounded,
                label: l10n.bloodGroupChip(patient.bloodType),
                certification: patient.isCertified('bloodType')
                    ? patient.certificationFor('bloodType')
                    : null,
              ),
              _SensitiveChip(
                icon: Icons.height_rounded,
                label: patient.heightCm == null
                    ? l10n.heightChip(l10n.notSet)
                    : l10n.heightChip(_numLabel(patient.heightCm, 'cm')),
                certification: patient.isCertified('heightCm')
                    ? patient.certificationFor('heightCm')
                    : null,
                empty: patient.heightCm == null,
              ),
              _SensitiveChip(
                icon: Icons.monitor_weight_rounded,
                label: patient.weightKg == null
                    ? l10n.weightChip(l10n.notSet)
                    : l10n.weightChip(_numLabel(patient.weightKg, 'kg')),
                certification: patient.isCertified('weightKg')
                    ? patient.certificationFor('weightKg')
                    : null,
                empty: patient.weightKg == null,
              ),
              ...patient.allergies.map(
                (item) => _Chip(
                  icon: Icons.warning_rounded,
                  label: item,
                  alert: true,
                ),
              ),
              ...patient.conditions.map(
                (item) => _Chip(icon: Icons.monitor_heart_rounded, label: item),
              ),
            ],
          ),
        ],
      ),
    );
  }
}

class _SensitiveChip extends StatelessWidget {
  const _SensitiveChip({
    required this.icon,
    required this.label,
    this.certification,
    this.empty = false,
  });

  final IconData icon;
  final String label;
  final FieldCertification? certification;
  final bool empty;

  @override
  Widget build(BuildContext context) {
    final l10n = context.l10n;
    final certified = certification != null;
    final color = certified
        ? AppColors.forest
        : empty
            ? AppColors.muted
            : AppColors.clay;
    final bg = certified
        ? AppColors.mintSoft
        : empty
            ? AppColors.sand
            : AppColors.claySoft;
    final tip = certified
        ? (certification!.facility.isEmpty
            ? l10n.certifiedByDoctor(certification!.clinicianName)
            : l10n.certifiedByDoctorFacility(
                certification!.clinicianName,
                certification!.facility,
              ))
        : l10n.awaitingDoctorCertification;
    return Tooltip(
      message: tip,
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 9),
        decoration: BoxDecoration(
          color: bg,
          borderRadius: BorderRadius.circular(999),
          border: Border.all(color: color.withValues(alpha: 0.18)),
        ),
        child: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            Icon(icon, size: 15, color: color),
            const SizedBox(width: 6),
            Text(
              label,
              style: GoogleFonts.manrope(
                fontWeight: FontWeight.w700,
                fontSize: 13,
                color: color,
              ),
            ),
            const SizedBox(width: 6),
            Icon(
              certified ? Icons.verified_rounded : Icons.hourglass_top_rounded,
              size: 16,
              color: color,
            ),
          ],
        ),
      ),
    );
  }
}

class _Chip extends StatelessWidget {
  const _Chip({required this.icon, required this.label, this.alert = false});

  final IconData icon;
  final String label;
  final bool alert;

  @override
  Widget build(BuildContext context) {
    final color = alert ? AppColors.danger : AppColors.forest;
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 9),
      decoration: BoxDecoration(
        color: alert ? AppColors.dangerSoft : AppColors.mintSoft,
        borderRadius: BorderRadius.circular(999),
        border: Border.all(color: color.withValues(alpha: 0.16)),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          Icon(icon, size: 15, color: color),
          const SizedBox(width: 6),
          Text(
            label,
            style: GoogleFonts.manrope(
              fontWeight: FontWeight.w700,
              fontSize: 13,
              color: color,
            ),
          ),
        ],
      ),
    );
  }
}

class _PulseCard extends StatelessWidget {
  const _PulseCard({required this.records});

  final List<HealthEvent> records;

  @override
  Widget build(BuildContext context) {
    final l10n = context.l10n;
    final visits = records.where((item) => item.kind == RecordKind.visit).length;
    final meds = records.where((item) => item.kind == RecordKind.prescription).length;
    final labs = records.where((item) => item.kind == RecordKind.lab).length;
    final radiology =
        records.where((item) => item.kind == RecordKind.radiology).length;

    return SambaCard(
      padding: const EdgeInsets.symmetric(horizontal: 4, vertical: 18),
      child: Row(
        children: [
          _PulseStat(
            value: visits,
            label: l10n.filterVisits,
            icon: Icons.medical_services_rounded,
            tint: AppColors.mintSoft,
            color: AppColors.forest,
          ),
          const _Divider(),
          _PulseStat(
            value: meds,
            label: l10n.medicines,
            icon: Icons.medication_rounded,
            tint: AppColors.infoSoft,
            color: AppColors.info,
          ),
          const _Divider(),
          _PulseStat(
            value: labs,
            label: l10n.labs,
            icon: Icons.biotech_rounded,
            tint: AppColors.claySoft,
            color: AppColors.clay,
          ),
          const _Divider(),
          _PulseStat(
            value: radiology,
            label: l10n.recordKindRadiology,
            icon: Icons.radar_rounded,
            tint: const Color(0xFFECEFF1),
            color: AppColors.ward,
          ),
        ],
      ),
    );
  }
}

class _Divider extends StatelessWidget {
  const _Divider();

  @override
  Widget build(BuildContext context) {
    return Container(width: 1, height: 46, color: AppColors.line);
  }
}

class _PulseStat extends StatelessWidget {
  const _PulseStat({
    required this.value,
    required this.label,
    required this.icon,
    required this.tint,
    required this.color,
  });

  final int value;
  final String label;
  final IconData icon;
  final Color tint;
  final Color color;

  @override
  Widget build(BuildContext context) {
    return Expanded(
      child: Column(
        children: [
          IconTile(icon: icon, tint: tint, color: color, size: 42),
          const SizedBox(height: 10),
          AnimatedCount(
            value: value,
            style: GoogleFonts.fraunces(
              fontSize: 26,
              fontWeight: FontWeight.w700,
              color: AppColors.ink,
              height: 1,
            ),
          ),
          const SizedBox(height: 3),
          Text(
            label,
            textAlign: TextAlign.center,
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
            style: GoogleFonts.manrope(
              color: AppColors.muted,
              fontWeight: FontWeight.w700,
              fontSize: 11,
            ),
          ),
        ],
      ),
    );
  }
}

class _AppointmentCard extends StatelessWidget {
  const _AppointmentCard({
    required this.slot,
    required this.onBook,
    required this.onOpenMessages,
  });

  final AppointmentSlot slot;
  final VoidCallback onBook;
  final VoidCallback onOpenMessages;

  @override
  Widget build(BuildContext context) {
    final l10n = context.l10n;
    // Home only shows a visit that is still ahead. A declined request is not
    // an upcoming visit, so it must not be the big card when nothing is up.
    final upcoming = appointmentIsUpcoming(slot);
    final unscheduled = !upcoming;
    final negotiating = upcoming && slot.isNegotiating;
    final pending = negotiating;
    final facility = l10n.facilityLabel(slot.facility);
    final specialty = l10n.specialtyLabel(slot.specialty);
    final locale = Localizations.localeOf(context).toString();
    final when = unscheduled
        ? toDoualaTime(DateTime.now())
        : doualaDisplay(slot.when);
    final date = unscheduled
        ? l10n.todayDate(DateFormat('d MMMM yyyy', locale).format(when))
        : DateFormat('d MMMM yyyy', locale).format(when);
    final hour = DateFormat('HH:mm').format(when);
    final label = unscheduled
        ? l10n.todayLabel
        : (negotiating ? l10n.negotiatingAvailability : l10n.nextAppointment);

    return PatternPanel(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              SectionLabel(label, light: true),
              const Spacer(),
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
                decoration: BoxDecoration(
                  color: AppColors.gold.withValues(alpha: 0.2),
                  borderRadius: BorderRadius.circular(999),
                ),
                child: Row(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Icon(
                      pending
                          ? Icons.hourglass_top_rounded
                          : Icons.schedule_rounded,
                      size: 13,
                      color: AppColors.gold,
                    ),
                    const SizedBox(width: 5),
                    Text(
                      hour,
                      style: GoogleFonts.manrope(
                        color: AppColors.gold,
                        fontWeight: FontWeight.w800,
                        fontSize: 12,
                      ),
                    ),
                  ],
                ),
              ),
            ],
          ),
          const SizedBox(height: 12),
          Text(
            date,
            style: GoogleFonts.fraunces(
              color: Colors.white,
              fontSize: 23,
              fontWeight: FontWeight.w600,
              letterSpacing: -0.3,
            ),
          ),
          if (negotiating) ...[
            const SizedBox(height: 8),
            Text(
              l10n.preferredTimeAwaiting,
              style: GoogleFonts.manrope(
                color: AppColors.mint,
                fontWeight: FontWeight.w700,
                fontSize: 13,
              ),
            ),
          ],
          const SizedBox(height: 10),
          Row(
            children: [
              const Icon(Icons.person_rounded, size: 15, color: AppColors.mint),
              const SizedBox(width: 7),
              Expanded(
                child: Text(
                  unscheduled ? l10n.noClinicianBooked : slot.clinician,
                  style: GoogleFonts.manrope(
                    color: AppColors.mint,
                    fontWeight: FontWeight.w700,
                    fontSize: 13.5,
                  ),
                ),
              ),
            ],
          ),
          const SizedBox(height: 6),
          Row(
            children: [
              const Icon(Icons.place_rounded, size: 15, color: AppColors.mint),
              const SizedBox(width: 7),
              Expanded(
                child: Text(
                  unscheduled
                      ? l10n.bookVisitWithDoctor
                      : (negotiating
                            ? l10n.continueNegotiating
                            : (facility.isNotEmpty
                                  ? facility
                                  : (specialty.isNotEmpty
                                        ? specialty
                                        : l10n.bookVisitWithDoctor))),
                  style: GoogleFonts.manrope(
                    color: AppColors.mint.withValues(alpha: 0.9),
                    fontSize: 13.5,
                  ),
                ),
              ),
            ],
          ),
          if (!unscheduled && specialty.isNotEmpty) ...[
            const SizedBox(height: 6),
            Row(
              children: [
                const Icon(Icons.local_hospital_rounded, size: 15, color: AppColors.mint),
                const SizedBox(width: 7),
                Expanded(
                  child: Text(
                    specialty,
                    style: GoogleFonts.manrope(
                      color: AppColors.mint.withValues(alpha: 0.9),
                      fontSize: 13.5,
                    ),
                  ),
                ),
              ],
            ),
          ],
          const SizedBox(height: 14),
          Container(
            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
            decoration: BoxDecoration(
              color: Colors.white.withValues(alpha: 0.1),
              borderRadius: BorderRadius.circular(14),
            ),
            child: Text(
              unscheduled
                  ? l10n.noAppointmentScheduled
                  : pending
                        ? '${slot.reason} · ${l10n.waitingForDoctor}'
                        : slot.reason,
              style: GoogleFonts.manrope(
                color: Colors.white,
                fontSize: 13,
                fontWeight: FontWeight.w600,
              ),
            ),
          ),
          const SizedBox(height: 12),
          SizedBox(
            width: double.infinity,
            child: FilledButton.tonalIcon(
              onPressed: negotiating ? onOpenMessages : onBook,
              style: FilledButton.styleFrom(
                backgroundColor: Colors.white.withValues(alpha: 0.16),
                foregroundColor: Colors.white,
              ),
              icon: Icon(
                unscheduled
                    ? Icons.event_available_rounded
                    : (negotiating
                          ? Icons.chat_bubble_outline_rounded
                          : Icons.edit_calendar_rounded),
                size: 18,
              ),
              label: Text(
                unscheduled
                    ? l10n.bookAppointment
                    : (negotiating
                          ? l10n.continueInMessages
                          : l10n.changeAppointment),
              ),
            ),
          ),
        ],
      ),
    );
  }
}

String _labStatusLabel(String status, bool fr) {
  switch (status) {
    case 'confirmed':
      return fr ? 'Confirmé par le laboratoire' : 'Confirmed by the lab';
    case 'sample_received':
      return fr ? 'Prélèvement reçu' : 'Sample received';
    case 'requested':
      return fr ? 'En attente de confirmation' : 'Awaiting confirmation';
    default:
      return status;
  }
}

class _LabVisitCard extends StatelessWidget {
  const _LabVisitCard({required this.booking, required this.onOpen});

  final LabBooking booking;
  final VoidCallback onOpen;

  @override
  Widget build(BuildContext context) {
    final fr = Localizations.localeOf(context).languageCode == 'fr';
    final locale = Localizations.localeOf(context).toString();
    final when = booking.when == null
        ? ''
        : DateFormat.yMMMEd(locale)
            .add_Hm()
            .format(doualaDisplay(booking.when!));
    final exams = booking.exams
        .map((exam) => exam.label(fr))
        .where((label) => label.trim().isNotEmpty)
        .join(', ');
    return SambaCard(
      onTap: onOpen,
      accent: AppColors.clay,
      padding: const EdgeInsets.fromLTRB(18, 14, 14, 14),
      child: Row(
        children: [
          const IconTile(
            icon: Icons.science_rounded,
            tint: AppColors.claySoft,
            color: AppColors.leaf,
            size: 42,
          ),
          const SizedBox(width: 12),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  fr ? 'Prélèvement de laboratoire' : 'Lab sample visit',
                  style: GoogleFonts.manrope(
                    color: AppColors.muted,
                    fontWeight: FontWeight.w800,
                    fontSize: 12.5,
                  ),
                ),
                const SizedBox(height: 2),
                Text(
                  booking.labName,
                  style: GoogleFonts.manrope(
                    fontWeight: FontWeight.w800,
                    fontSize: 15.5,
                  ),
                ),
                if (when.isNotEmpty)
                  Padding(
                    padding: const EdgeInsets.only(top: 3),
                    child: Text(
                      when,
                      style: GoogleFonts.manrope(fontWeight: FontWeight.w700),
                    ),
                  ),
                if (exams.isNotEmpty)
                  Padding(
                    padding: const EdgeInsets.only(top: 3),
                    child: Text(
                      exams,
                      style: GoogleFonts.manrope(
                        color: AppColors.muted,
                        fontSize: 12.5,
                      ),
                    ),
                  ),
                Padding(
                  padding: const EdgeInsets.only(top: 3),
                  child: Text(
                    _labStatusLabel(booking.status, fr),
                    style: GoogleFonts.manrope(
                      color: AppColors.forest,
                      fontWeight: FontWeight.w800,
                      fontSize: 12.5,
                    ),
                  ),
                ),
              ],
            ),
          ),
          const Icon(
            Icons.arrow_forward_rounded,
            color: AppColors.muted,
            size: 18,
          ),
        ],
      ),
    );
  }
}

class _VisitPreview extends StatelessWidget {
  const _VisitPreview({required this.event, required this.onOpen});

  final HealthEvent event;
  final VoidCallback onOpen;

  @override
  Widget build(BuildContext context) {
    return SambaCard(
      onTap: onOpen,
      accent: RecordStyle.color(event.kind),
      padding: const EdgeInsets.fromLTRB(24, 18, 18, 18),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              KindBadge(kind: event.kind),
              const Spacer(),
              const Icon(
                Icons.arrow_forward_rounded,
                color: AppColors.muted,
                size: 18,
              ),
            ],
          ),
          const SizedBox(height: 12),
          Text(
            context.l10n.recordTitle(event.title),
            style: GoogleFonts.manrope(
              fontWeight: FontWeight.w800,
              fontSize: 17,
              color: AppColors.ink,
            ),
          ),
          const SizedBox(height: 4),
          Text(
            '${event.actor}  •  ${event.facility}',
            style: GoogleFonts.manrope(
              color: AppColors.muted,
              fontWeight: FontWeight.w600,
              fontSize: 13,
            ),
          ),
          const SizedBox(height: 10),
          Text(
            event.summary,
            style: GoogleFonts.manrope(height: 1.5, color: AppColors.ink),
          ),
          const SizedBox(height: 14),
          IntegrityChip(hash: event.hash),
        ],
      ),
    );
  }
}

class _QuickAction extends StatelessWidget {
  const _QuickAction({
    required this.icon,
    required this.label,
    required this.tint,
    required this.color,
    required this.onTap,
  });

  final IconData icon;
  final String label;
  final Color tint;
  final Color color;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    return Pressable(
      onTap: onTap,
      child: Container(
        padding: const EdgeInsets.symmetric(vertical: 18),
        decoration: BoxDecoration(
          color: AppColors.cream,
          borderRadius: BorderRadius.circular(22),
          border: Border.all(color: AppColors.line.withValues(alpha: 0.8)),
          boxShadow: AppColors.softShadow,
        ),
        child: Column(
          children: [
            IconTile(icon: icon, tint: tint, color: color, size: 46),
            const SizedBox(height: 10),
            Text(
              label,
              style: GoogleFonts.manrope(
                fontWeight: FontWeight.w800,
                fontSize: 13,
                color: AppColors.ink,
              ),
            ),
          ],
        ),
      ),
    );
  }
}
