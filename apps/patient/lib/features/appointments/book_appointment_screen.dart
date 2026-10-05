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
  final _reason = TextEditingController(text: 'General consultation');
  List<ClinicianProfile> _doctors = const [];
  List<DateTime> _slots = const [];
  ClinicianProfile? _selected;
  DateTime _day = DateTime.now().add(const Duration(days: 1));
  DateTime? _slot;
  var _loading = true;
  var _slotsLoading = false;
  var _busy = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    _loadDoctors();
  }

  @override
  void dispose() {
    _search.dispose();
    _reason.dispose();
    super.dispose();
  }

  Future<void> _loadDoctors([String query = '']) async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final doctors =
          await ref.read(walletProvider.notifier).searchDoctors(query: query);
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
        _error = '$error'.replaceFirst('Exception: ', '');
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
    final now = DateTime.now();
    final picked = await showDatePicker(
      context: context,
      initialDate: _day.isBefore(now) ? now.add(const Duration(days: 1)) : _day,
      firstDate: DateTime(now.year, now.month, now.day),
      lastDate: now.add(const Duration(days: 180)),
      helpText: context.l10n.appointmentDay,
    );
    if (picked != null && mounted) {
      setState(() {
        _day = picked;
        _slot = null;
      });
      await _loadSlots();
    }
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
      final slots = await ref.read(walletProvider.notifier).doctorSlots(
            clinicianId: doctor.id,
            day: _day,
          );
      if (!mounted) return;
      setState(() {
        _slots = slots;
        _slotsLoading = false;
        if (_slot != null && slots.every((item) => item != _slot)) {
          _slot = null;
        }
      });
    } catch (error) {
      if (!mounted) return;
      setState(() {
        _slotsLoading = false;
        _slots = const [];
        _error = '$error'.replaceFirst('Exception: ', '');
      });
    }
  }

  Future<void> _book() async {
    final doctor = _selected;
    final when = _slot;
    if (doctor == null) {
      setState(() => _error = context.l10n.selectDoctorFirst);
      return;
    }
    if (when == null) {
      setState(() => _error = 'Pick an open slot from the doctor availability.');
      return;
    }
    if (when.isBefore(DateTime.now())) {
      setState(() => _error = context.l10n.pickFutureTime);
      return;
    }
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final result = await ref.read(walletProvider.notifier).bookAppointment(
            clinicianId: doctor.id,
            when: when,
            reason: _reason.text.trim().isEmpty
                ? context.l10n.consultation
                : _reason.text.trim(),
          );
      if (!mounted) return;
      final threadId = result.threadId.isNotEmpty
          ? result.threadId
          : result.appointment.threadId;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(
            result.policy.isNotEmpty
                ? result.policy
                : 'Preferred time sent to ${doctor.displayName}. Continue in Messages.',
          ),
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
        _error = '$error'.replaceFirst('Exception: ', '');
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      body: SambaBackground(
        child: SafeArea(
          child: ListView(
            padding: const EdgeInsets.fromLTRB(20, 12, 20, 28),
            children: [
              FadeSlideIn(
                child: Row(
                  children: [
                    Pressable(
                      onTap: () => context.go('/wallet'),
                      child: Container(
                        width: 42,
                        height: 42,
                        decoration: BoxDecoration(
                          color: AppColors.cream,
                          borderRadius: BorderRadius.circular(14),
                          border: Border.all(color: AppColors.line),
                        ),
                        child: const Icon(Icons.arrow_back_rounded, size: 20),
                      ),
                    ),
                    const SizedBox(width: 14),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            context.l10n.bookVisitTitle,
                            style: GoogleFonts.fraunces(
                              fontSize: 24,
                              fontWeight: FontWeight.w600,
                              color: AppColors.ink,
                            ),
                          ),
                          Text(
                            'Propose a time, then negotiate availability in Messages',
                            style: GoogleFonts.manrope(
                              color: AppColors.muted,
                              fontWeight: FontWeight.w700,
                              fontSize: 13,
                            ),
                          ),
                        ],
                      ),
                    ),
                  ],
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
                        context.l10n.findDoctor,
                        style: GoogleFonts.fraunces(
                          fontSize: 22,
                          fontWeight: FontWeight.w600,
                        ),
                      ),
                      const SizedBox(height: 8),
                      Text(
                        context.l10n.findDoctorHint,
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
                          labelText: context.l10n.searchDoctorHint,
                          prefixIcon: const Icon(Icons.search_rounded),
                          suffixIcon: IconButton(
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
                    context.l10n.noDoctorsMatch,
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
                        context.l10n.whenAndWhy,
                        style: GoogleFonts.fraunces(
                          fontSize: 22,
                          fontWeight: FontWeight.w600,
                        ),
                      ),
                      const SizedBox(height: 14),
                      OutlinedButton.icon(
                        onPressed: _pickDay,
                        icon: const Icon(Icons.calendar_today_rounded),
                        label: Text(DateFormat('d MMM yyyy').format(_day)),
                      ),
                      const SizedBox(height: 12),
                      if (_selected == null)
                        Text(
                          'Select a doctor to see open slots.',
                          style: GoogleFonts.manrope(color: AppColors.muted),
                        )
                      else if (_slotsLoading)
                        const Padding(
                          padding: EdgeInsets.symmetric(vertical: 8),
                          child: LinearProgressIndicator(),
                        )
                      else if (_slots.isEmpty)
                        Text(
                          'No open slots on this day for ${_selected!.displayName}. Try another day.',
                          style: GoogleFonts.manrope(
                            color: AppColors.muted,
                            fontWeight: FontWeight.w700,
                          ),
                        )
                      else
                        Wrap(
                          spacing: 8,
                          runSpacing: 8,
                          children: [
                            for (final slot in _slots)
                              ChoiceChip(
                                label: Text(DateFormat('HH:mm').format(slot)),
                                selected: _slot == slot,
                                onSelected: (_) => setState(() => _slot = slot),
                              ),
                          ],
                        ),
                      const SizedBox(height: 12),
                      TextField(
                        controller: _reason,
                        textCapitalization: TextCapitalization.sentences,
                        decoration: InputDecoration(
                          labelText: context.l10n.reasonForVisit,
                          prefixIcon: const Icon(Icons.notes_rounded),
                        ),
                      ),
                      if (_selected != null) ...[
                        const SizedBox(height: 12),
                        Text(
                          context.l10n.bookingWith(
                            _selected!.displayName,
                            _selected!.facility,
                          ),
                          style: GoogleFonts.manrope(
                            color: AppColors.forest,
                            fontWeight: FontWeight.w800,
                          ),
                        ),
                      ],
                      if (_error != null) ...[
                        const SizedBox(height: 12),
                        Text(
                          _error!,
                          style: GoogleFonts.manrope(
                            color: AppColors.danger,
                            fontWeight: FontWeight.w700,
                          ),
                        ),
                      ],
                      const SizedBox(height: 16),
                      FilledButton.icon(
                        onPressed: _busy ? null : _book,
                        icon: _busy
                            ? const SizedBox(
                                width: 18,
                                height: 18,
                                child: CircularProgressIndicator(strokeWidth: 2),
                              )
                            : const Icon(Icons.event_available_rounded),
                        label: Text(_busy ? 'Sending…' : 'Propose time and open chat'),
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
                  doctor.specialty,
                  style: GoogleFonts.manrope(
                    color: AppColors.forest,
                    fontWeight: FontWeight.w700,
                    fontSize: 13.5,
                  ),
                ),
                const SizedBox(height: 4),
                Text(
                  '${doctor.facility} · ${doctor.city}',
                  style: GoogleFonts.manrope(
                    color: AppColors.muted,
                    fontWeight: FontWeight.w600,
                    fontSize: 13,
                  ),
                ),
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
                    '${doctor.yearsExperience} years experience',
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
