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

class BookAppointmentScreen extends ConsumerStatefulWidget {
  const BookAppointmentScreen({super.key});

  @override
  ConsumerState<BookAppointmentScreen> createState() =>
      _BookAppointmentScreenState();
}

class _BookAppointmentScreenState extends ConsumerState<BookAppointmentScreen> {
  final _search = TextEditingController();
  final _reason = TextEditingController();
  List<ClinicianProfile> _doctors = const [];
  List<DateTime> _slots = const [];
  ClinicianProfile? _selected;
  DateTime _day = doualaToday().add(const Duration(days: 1));
  DateTime? _slot;
  var _loading = true;
  var _slotsLoading = false;
  var _busy = false;
  var _seededReason = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    _loadDoctors();
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (!_seededReason) {
      _reason.text = context.l10n.generalConsultation;
      _seededReason = true;
    }
  }

  @override
  void dispose() {
    _search.dispose();
    _reason.dispose();
    super.dispose();
  }

  void _goBack() {
    if (context.canPop()) {
      context.pop();
    } else {
      context.go('/wallet');
    }
  }

  Future<void> _loadDoctors([String query = '']) async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final doctors = await ref
          .read(walletProvider.notifier)
          .searchDoctors(query: query);
      if (!mounted) return;
      setState(() {
        _doctors = doctors;
        _loading = false;
        if (_selected != null &&
            doctors.every((item) => item.id != _selected!.id)) {
          _selected = null;
          _slots = const [];
          _slot = null;
        }
      });
      if (_selected != null) {
        await _loadSlots();
      }
    } catch (error) {
      if (!mounted) return;
      setState(() {
        _loading = false;
        _error = context.l10n.friendlyError(error);
      });
    }
  }

  Future<void> _selectDoctor(ClinicianProfile doctor) async {
    setState(() {
      _selected = doctor;
      _slot = null;
      _error = null;
    });
    await _loadSlots();
  }

  Future<void> _pickDay() async {
    final today = doualaToday();
    final picked = await showDatePicker(
      context: context,
      locale: Localizations.localeOf(context),
      initialDate: _day.isBefore(today)
          ? today.add(const Duration(days: 1))
          : _day,
      firstDate: today,
      lastDate: today.add(const Duration(days: 180)),
      helpText: context.l10n.appointmentDay,
    );
    if (picked != null && mounted) {
      setState(() {
        _day = picked;
        _slot = null;
        _error = null;
      });
      await _loadSlots();
    }
  }

  Future<void> _pickCustomTime() async {
    final initial = _slot != null
        ? TimeOfDay.fromDateTime(_slot!)
        : const TimeOfDay(hour: 9, minute: 30);
    final picked = await showTimePicker(
      context: context,
      initialTime: initial,
      helpText: context.l10n.appointmentTime,
    );
    if (picked == null || !mounted) return;
    final when = DateTime(
      _day.year,
      _day.month,
      _day.day,
      picked.hour,
      picked.minute,
    );
    setState(() {
      _slot = when;
      _error = null;
    });
  }

  Future<void> _loadSlots() async {
    final doctor = _selected;
    if (doctor == null) {
      setState(() {
        _slots = const [];
        _slot = null;
      });
      return;
    }
    setState(() {
      _slotsLoading = true;
      _error = null;
    });
    try {
      final slots = await ref
          .read(walletProvider.notifier)
          .doctorSlots(clinicianId: doctor.id, day: _day);
      if (!mounted) return;
      setState(() {
        _slots = slots;
        _slotsLoading = false;
      });
    } catch (error) {
      if (!mounted) return;
      setState(() {
        _slotsLoading = false;
        _slots = const [];
        _error = context.l10n.friendlyError(error);
      });
    }
  }

  bool _sameMinute(DateTime a, DateTime b) =>
      a.year == b.year &&
      a.month == b.month &&
      a.day == b.day &&
      a.hour == b.hour &&
      a.minute == b.minute;

  Future<void> _book() async {
    final l10n = context.l10n;
    final doctor = _selected;
    final when = _slot;
    if (doctor == null) {
      setState(() => _error = l10n.selectDoctorFirst);
      return;
    }
    if (when == null) {
      setState(() => _error = l10n.pickOpenSlot);
      return;
    }
    if (doualaWallClockToUtc(when).isBefore(DateTime.now().toUtc())) {
      setState(() => _error = l10n.pickFutureTime);
      return;
    }
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final result = await ref
          .read(walletProvider.notifier)
          .bookAppointment(
            clinicianId: doctor.id,
            when: when,
            reason: _reason.text.trim().isEmpty
                ? l10n.consultation
                : _reason.text.trim(),
            clinicianName: doctor.displayName,
          );
      if (!mounted) return;
      if (!ref.read(walletProvider).apiReachable) {
        setState(() => _busy = false);
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(l10n.appointmentQueuedOffline)),
        );
        return;
      }
      final threadId = result.threadId.isNotEmpty
          ? result.threadId
          : result.appointment.threadId;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(l10n.preferredTimeSent(doctor.displayName)),
        ),
      );
      if (threadId.isNotEmpty) {
        context.go('/messages/${Uri.encodeComponent(threadId)}');
      } else {
        context.go('/messages');
      }
    } catch (error) {
      if (!mounted) return;
      setState(() {
        _busy = false;
        _error = context.l10n.friendlyError(error);
      });
    }
  }

  bool get _canSubmit =>
      !_busy && _selected != null && _slot != null && !_slotsLoading;

  @override
  Widget build(BuildContext context) {
    final l10n = context.l10n;
    final locale = Localizations.localeOf(context).toString();
    final dayLabel = DateFormat.yMMMd(locale).format(_day);
    final preferredLabel = _slot == null
        ? null
        : DateFormat.yMMMd(locale).add_Hm().format(_slot!);

    return Scaffold(
      body: SambaBackground(
        child: SafeArea(
          child: ListView(
            padding: const EdgeInsets.fromLTRB(20, 12, 20, 28),
            children: [
              FadeSlideIn(
                child: ScreenHeader(
                  title: l10n.bookVisitTitle,
                  subtitle: l10n.bookVisitNegotiateHint,
                  onBack: _goBack,
                ),
              ),
              const SizedBox(height: 18),
              FadeSlideIn(
                order: 1,
                child: SambaCard(
                  padding: const EdgeInsets.all(18),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        l10n.findDoctor,
                        style: GoogleFonts.fraunces(
                          fontSize: 22,
                          fontWeight: FontWeight.w600,
                          color: AppColors.ink,
                        ),
                      ),
                      const SizedBox(height: 8),
                      Text(
                        l10n.findDoctorHint,
                        style: GoogleFonts.manrope(
                          color: AppColors.muted,
                          height: 1.45,
                          fontWeight: FontWeight.w600,
                        ),
                      ),
                      const SizedBox(height: 14),
                      TextField(
                        controller: _search,
                        textInputAction: TextInputAction.search,
                        onSubmitted: _loadDoctors,
                        decoration: InputDecoration(
                          labelText: l10n.searchDoctorHint,
                          prefixIcon: const Icon(Icons.search_rounded),
                          suffixIcon: IconButton(
                            tooltip: l10n.findDoctor,
                            onPressed: () => _loadDoctors(_search.text),
                            icon: const Icon(Icons.arrow_forward_rounded),
                          ),
                        ),
                      ),
                    ],
                  ),
                ),
              ),
              const SizedBox(height: 16),
              if (_loading)
                const Padding(
                  padding: EdgeInsets.symmetric(vertical: 24),
                  child: Center(child: CircularProgressIndicator()),
                )
              else if (_doctors.isEmpty)
                SambaCard(
                  child: Text(
                    l10n.noDoctorsMatch,
                    style: GoogleFonts.manrope(
                      color: AppColors.muted,
                      height: 1.45,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                )
              else
                for (var i = 0; i < _doctors.length; i++)
                  Padding(
                    padding: const EdgeInsets.only(bottom: 10),
                    child: FadeSlideIn(
                      order: 2 + i,
                      child: _DoctorTile(
                        doctor: _doctors[i],
                        selected: _selected?.id == _doctors[i].id,
                        onTap: () => _selectDoctor(_doctors[i]),
                      ),
                    ),
                  ),
              const SizedBox(height: 8),
              FadeSlideIn(
                order: 20,
                child: SambaCard(
                  padding: const EdgeInsets.all(18),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        l10n.whenAndWhy,
                        style: GoogleFonts.fraunces(
                          fontSize: 22,
                          fontWeight: FontWeight.w600,
                          color: AppColors.ink,
                        ),
                      ),
                      const SizedBox(height: 14),
                      SizedBox(
                        width: double.infinity,
                        child: OutlinedButton.icon(
                          onPressed: _pickDay,
                          icon: const Icon(Icons.calendar_today_rounded),
                          label: Text(dayLabel),
                        ),
                      ),
                      const SizedBox(height: 12),
                      if (_selected == null)
                        Text(
                          l10n.selectDoctorForSlots,
                          style: GoogleFonts.manrope(
                            color: AppColors.muted,
                            fontWeight: FontWeight.w600,
                            height: 1.4,
                          ),
                        )
                      else if (_slotsLoading)
                        const Padding(
                          padding: EdgeInsets.symmetric(vertical: 8),
                          child: LinearProgressIndicator(),
                        )
                      else ...[
                        Text(
                          l10n.openSlotsLabel,
                          style: GoogleFonts.manrope(
                            fontWeight: FontWeight.w800,
                            color: AppColors.ink,
                            fontSize: 13,
                          ),
                        ),
                        const SizedBox(height: 8),
                        if (_slots.isEmpty)
                          Text(
                            l10n.noOpenSlotsForDoctor(_selected!.displayName),
                            style: GoogleFonts.manrope(
                              color: AppColors.muted,
                              fontWeight: FontWeight.w700,
                              height: 1.4,
                            ),
                          )
                        else
                          Wrap(
                            spacing: 8,
                            runSpacing: 8,
                            children: [
                              for (final slot in _slots)
                                ChoiceChip(
                                  label: Text(
                                    DateFormat.Hm(locale).format(slot),
                                  ),
                                  selected:
                                      _slot != null &&
                                      _sameMinute(_slot!, slot),
                                  onSelected: (_) => setState(() {
                                    _slot = slot;
                                    _error = null;
                                  }),
                                ),
                            ],
                          ),
                        const SizedBox(height: 12),
                        SizedBox(
                          width: double.infinity,
                          child: OutlinedButton.icon(
                            onPressed: _pickCustomTime,
                            icon: const Icon(Icons.schedule_rounded),
                            label: Text(l10n.proposeAnotherTime),
                          ),
                        ),
                        if (preferredLabel != null) ...[
                          const SizedBox(height: 10),
                          Text(
                            l10n.selectedPreferredTime(preferredLabel),
                            style: GoogleFonts.manrope(
                              color: AppColors.forestDeep,
                              fontWeight: FontWeight.w800,
                            ),
                          ),
                        ],
                      ],
                      const SizedBox(height: 12),
                      TextField(
                        controller: _reason,
                        textCapitalization: TextCapitalization.sentences,
                        decoration: InputDecoration(
                          labelText: l10n.reasonForVisit,
                          prefixIcon: const Icon(Icons.notes_rounded),
                        ),
                      ),
                      if (_selected != null) ...[
                        const SizedBox(height: 12),
                        Text(
                          l10n.bookingWith(
                            _selected!.displayName,
                            l10n.facilityLabel(_selected!.facility).isNotEmpty
                                ? l10n.facilityLabel(_selected!.facility)
                                : (_selected!.city.isNotEmpty
                                      ? _selected!.city
                                      : l10n.specialtyLabel(
                                          _selected!.specialty,
                                        )),
                          ),
                          style: GoogleFonts.manrope(
                            color: AppColors.forest,
                            fontWeight: FontWeight.w800,
                          ),
                        ),
                      ],
                      if (_error != null) ...[
                        const SizedBox(height: 14),
                        ErrorBanner(
                          message: _error!,
                          hint: l10n.errorBannerHint,
                        ),
                      ],
                      const SizedBox(height: 16),
                      SizedBox(
                        width: double.infinity,
                        child: FilledButton.icon(
                          onPressed: _canSubmit ? _book : null,
                          icon: _busy
                              ? const SizedBox(
                                  width: 18,
                                  height: 18,
                                  child: CircularProgressIndicator(
                                    strokeWidth: 2,
                                    color: Colors.white,
                                  ),
                                )
                              : const Icon(Icons.event_available_rounded),
                          label: Text(
                            _busy ? l10n.sendingProposal : l10n.proposeTimeCta,
                          ),
                        ),
                      ),
                    ],
                  ),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _DoctorTile extends StatelessWidget {
  const _DoctorTile({
    required this.doctor,
    required this.selected,
    required this.onTap,
  });

  final ClinicianProfile doctor;
  final bool selected;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final l10n = context.l10n;
    return SambaCard(
      onTap: onTap,
      accent: selected ? AppColors.forest : null,
      padding: const EdgeInsets.all(16),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          IconTile(
            icon: Icons.medical_services_rounded,
            tint: selected ? AppColors.mintSoft : AppColors.infoSoft,
            color: selected ? AppColors.forest : AppColors.info,
            size: 46,
          ),
          const SizedBox(width: 12),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  doctor.displayName,
                  style: GoogleFonts.manrope(
                    fontWeight: FontWeight.w800,
                    fontSize: 16,
                    color: AppColors.ink,
                  ),
                ),
                const SizedBox(height: 2),
                Text(
                  l10n.specialtyLabel(doctor.specialty),
                  style: GoogleFonts.manrope(
                    color: AppColors.forest,
                    fontWeight: FontWeight.w700,
                    fontSize: 13.5,
                  ),
                ),
                if ([
                  l10n.facilityLabel(doctor.facility),
                  doctor.city,
                ].any((part) => part.trim().isNotEmpty)) ...[
                  const SizedBox(height: 4),
                  Text(
                    [
                      l10n.facilityLabel(doctor.facility),
                      doctor.city,
                    ].where((part) => part.trim().isNotEmpty).join(' · '),
                    style: GoogleFonts.manrope(
                      color: AppColors.muted,
                      fontWeight: FontWeight.w600,
                      fontSize: 13,
                    ),
                  ),
                ],
                if (doctor.bio.isNotEmpty) ...[
                  const SizedBox(height: 6),
                  Text(
                    doctor.bio,
                    maxLines: 2,
                    overflow: TextOverflow.ellipsis,
                    style: GoogleFonts.manrope(
                      color: AppColors.muted,
                      height: 1.4,
                      fontSize: 12.5,
                    ),
                  ),
                ],
                if (doctor.yearsExperience > 0) ...[
                  const SizedBox(height: 6),
                  Text(
                    l10n.yearsExperience(doctor.yearsExperience),
                    style: GoogleFonts.manrope(
                      color: AppColors.ink,
                      fontWeight: FontWeight.w700,
                      fontSize: 12,
                    ),
                  ),
                ],
              ],
            ),
          ),
          Icon(
            selected ? Icons.check_circle_rounded : Icons.circle_outlined,
            color: selected ? AppColors.forest : AppColors.muted,
          ),
        ],
      ),
    );
  }
}
