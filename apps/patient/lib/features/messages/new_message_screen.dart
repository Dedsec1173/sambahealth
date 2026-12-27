import 'dart:async';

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
import '../../data/api/care_network_api.dart';
import '../../data/models/models.dart';

class NewMessageScreen extends ConsumerStatefulWidget {
  const NewMessageScreen({super.key});

  @override
  ConsumerState<NewMessageScreen> createState() => _NewMessageScreenState();
}

class _NewMessageScreenState extends ConsumerState<NewMessageScreen> {
  final _search = TextEditingController();
  final _body = TextEditingController();
  List<ClinicianProfile> _doctors = const [];
  ClinicianProfile? _selected;
  var _loading = true;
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
    _body.dispose();
    super.dispose();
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
      });
    } catch (error) {
      if (!mounted) return;
      setState(() {
        _loading = false;
        _error = '$error'.replaceFirst('Exception: ', '');
      });
    }
  }

  Future<void> _send() async {
    final doctor = _selected;
    final text = _body.text.trim();
    if (doctor == null) {
      setState(() => _error = 'Select a doctor first.');
      return;
    }
    if (text.isEmpty) {
      setState(() => _error = 'Write a message before sending.');
      return;
    }
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final offline = !ref.read(walletProvider).apiReachable;
      await ref
          .read(walletProvider.notifier)
          .sendMessage(body: text, clinicianId: doctor.id);
      if (offline) {
        if (!mounted) return;
        _body.clear();
        setState(() => _busy = false);
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(
            content: Text(
              'Message queued. It will send when the API is reachable.',
            ),
          ),
        );
        return;
      }
      final threads = await ref
          .read(walletProvider.notifier)
          .listMessageThreads();
      final match = threads
          .where((item) => item.clinicianId == doctor.id)
          .firstOrNull;
      if (!mounted) return;
      if (match != null) {
        context.go('/messages/${Uri.encodeComponent(match.id)}');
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
                      onTap: () => context.go('/messages'),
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
                      child: Text(
                        'New message',
                        style: GoogleFonts.fraunces(
                          fontSize: 24,
                          fontWeight: FontWeight.w600,
                          color: AppColors.ink,
                        ),
                      ),
                    ),
                  ],
                ),
              ),
              const SizedBox(height: 16),
              TextField(
                controller: _search,
                textInputAction: TextInputAction.search,
                onSubmitted: _loadDoctors,
                decoration: InputDecoration(
                  labelText: 'Search doctors',
                  prefixIcon: const Icon(Icons.search_rounded),
                  suffixIcon: IconButton(
                    onPressed: () => _loadDoctors(_search.text),
                    icon: const Icon(Icons.arrow_forward_rounded),
                  ),
                ),
              ),
              const SizedBox(height: 14),
              if (_loading)
                const Center(child: CircularProgressIndicator())
              else
                for (final doctor in _doctors)
                  Padding(
                    padding: const EdgeInsets.only(bottom: 10),
                    child: SambaCard(
                      onTap: () => setState(() => _selected = doctor),
                      accent: _selected?.id == doctor.id
                          ? AppColors.forest
                          : null,
                      padding: const EdgeInsets.all(14),
                      child: Row(
                        children: [
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(
                                  doctor.displayName,
                                  style: GoogleFonts.manrope(
                                    fontWeight: FontWeight.w800,
                                  ),
                                ),
                                Text(
                                  [
                                    context.l10n.specialtyLabel(doctor.specialty),
                                    context.l10n.facilityLabel(doctor.facility),
                                  ].where((part) => part.trim().isNotEmpty).join(' · '),
                                  style: GoogleFonts.manrope(
                                    color: AppColors.muted,
                                    fontWeight: FontWeight.w600,
                                    fontSize: 12.5,
                                  ),
                                ),
                              ],
                            ),
                          ),
                          Icon(
                            _selected?.id == doctor.id
                                ? Icons.check_circle_rounded
                                : Icons.circle_outlined,
                            color: AppColors.forest,
                          ),
                        ],
                      ),
                    ),
                  ),
              const SizedBox(height: 12),
              TextField(
                controller: _body,
                minLines: 4,
                maxLines: 6,
                textCapitalization: TextCapitalization.sentences,
                decoration: const InputDecoration(
                  labelText: 'Your message',
                  alignLabelWithHint: true,
                ),
              ),
              if (_error != null) ...[
                const SizedBox(height: 10),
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
                onPressed: _busy ? null : _send,
                icon: _busy
                    ? const SizedBox(
                        width: 18,
                        height: 18,
                        child: CircularProgressIndicator(strokeWidth: 2),
                      )
                    : const Icon(Icons.send_rounded),
                label: Text(_busy ? 'Sending…' : 'Send message'),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class MessageThreadScreen extends ConsumerStatefulWidget {
  const MessageThreadScreen({super.key, required this.threadId});

  final String threadId;

  @override
  ConsumerState<MessageThreadScreen> createState() =>
      _MessageThreadScreenState();
}

class _MessageThreadScreenState extends ConsumerState<MessageThreadScreen> {
  final _body = TextEditingController();
  final _scroll = ScrollController();
  MessageThread? _thread;
  List<ThreadMessage> _messages = const [];
  AppointmentSlot? _negotiation;
  Timer? _poll;
  var _loading = true;
  var _busy = false;
  String? _error;

  bool get _fr => Localizations.localeOf(
    context,
  ).languageCode.toLowerCase().startsWith('fr');

  @override
  void initState() {
    super.initState();
    _load();
    // A doctor can decline or propose a time while this screen is open. Poll
    // quietly so the availability banner always matches the server.
    _poll = Timer.periodic(
      const Duration(seconds: 5),
      (_) => _refreshQuietly(),
    );
  }

  @override
  void dispose() {
    _poll?.cancel();
    _body.dispose();
    _scroll.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final detail = await ref
          .read(walletProvider.notifier)
          .fetchMessageThread(widget.threadId);
      if (!mounted) return;
      setState(() {
        _thread = detail.thread;
        _messages = detail.messages;
        _negotiation = detail.negotiation;
        _loading = false;
      });
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (_scroll.hasClients) {
          _scroll.jumpTo(_scroll.position.maxScrollExtent);
        }
      });
    } catch (error) {
      if (!mounted) return;
      setState(() {
        _loading = false;
        _error = '$error'.replaceFirst('Exception: ', '');
      });
    }
  }

  /// Reload the thread without a spinner or an error banner. Called by the
  /// poll timer so a decision made by the doctor shows up without a refresh.
  Future<void> _refreshQuietly() async {
    if (_busy || _loading) return;
    try {
      final detail = await ref
          .read(walletProvider.notifier)
          .fetchMessageThread(widget.threadId);
      if (!mounted) return;
      final wasNegotiating = _negotiation?.isNegotiating ?? false;
      final nowNegotiating = detail.negotiation?.isNegotiating ?? false;
      setState(() {
        _thread = detail.thread;
        _messages = detail.messages;
        _negotiation = detail.negotiation;
      });
      if (wasNegotiating != nowNegotiating) {
        // Keep the Home and Visits cards in step with the chat banner.
        await ref.read(walletProvider.notifier).refreshFromApi();
      }
    } catch (_) {
      // Keep the current thread; the next poll tries again.
    }
  }

  Future<void> _acceptProposal() async {
    final negotiation = _negotiation;
    if (negotiation == null || !negotiation.isNegotiating || _busy) return;
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await ref
          .read(walletProvider.notifier)
          .negotiateAppointment(
            appointmentId: negotiation.id,
            action: 'confirm',
          );
      await _load();
      if (!mounted) return;
      setState(() => _busy = false);
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(
            _fr
                ? 'Horaire accepté. Le rendez-vous est confirmé.'
                : 'Time accepted. Your visit is confirmed.',
          ),
        ),
      );
    } catch (error) {
      if (!mounted) return;
      setState(() {
        _busy = false;
        _error = '$error'.replaceFirst('Exception: ', '');
      });
    }
  }

  Future<void> _proposeAlternate() async {
    final negotiation = _negotiation;
    if (negotiation == null || !negotiation.isNegotiating) return;
    final today = doualaToday();
    final wall = doualaDisplay(negotiation.when);
    final current = DateTime(
      wall.year,
      wall.month,
      wall.day,
      wall.hour,
      wall.minute,
    );
    final ahead = doualaWallClockToUtc(current).isAfter(DateTime.now().toUtc());
    final day = await showDatePicker(
      context: context,
      initialDate: ahead
          ? current
          : today.add(const Duration(days: 1)),
      firstDate: today,
      lastDate: today.add(const Duration(days: 180)),
      helpText: _fr ? 'Proposer un autre jour' : 'Suggest another day',
    );
    if (day == null || !mounted) return;
    final time = await showTimePicker(
      context: context,
      initialTime: TimeOfDay.fromDateTime(current),
      helpText: _fr ? 'Proposer un autre horaire' : 'Suggest another time',
    );
    if (time == null || !mounted) return;
    final when = DateTime(day.year, day.month, day.day, time.hour, time.minute);
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await ref
          .read(walletProvider.notifier)
          .negotiateAppointment(
            appointmentId: negotiation.id,
            action: 'propose',
            when: when,
          );
      await _load();
      if (!mounted) return;
      setState(() => _busy = false);
    } catch (error) {
      if (!mounted) return;
      setState(() {
        _busy = false;
        _error = '$error'.replaceFirst('Exception: ', '');
      });
    }
  }

  Future<void> _send() async {
    final text = _body.text.trim();
    if (text.isEmpty || _thread == null) return;
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final message = await ref
          .read(walletProvider.notifier)
          .sendMessage(
            body: text,
            threadId: widget.threadId,
            clinicianId: _thread!.clinicianId,
          );
      _body.clear();
      if (message.meta['pending'] == true) {
        if (!mounted) return;
        setState(() => _busy = false);
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(
            content: Text(
              'Message queued. It will send when the API is reachable.',
            ),
          ),
        );
        return;
      }
      await _load();
      if (!mounted) return;
      setState(() => _busy = false);
    } catch (error) {
      if (!mounted) return;
      setState(() {
        _busy = false;
        _error = '$error'.replaceFirst('Exception: ', '');
      });
    }
  }

  Future<void> _shareConsent() async {
    if (_thread == null || _busy) return;
    final fr = _fr;
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text(fr ? 'Partager votre code d\'accès' : 'Share your access code'),
        content: Text(
          fr
              ? 'Cela permettra à ${_thread!.clinicianName} d\'accéder à votre dossier médical pendant 7 jours.'
              : 'This will let ${_thread!.clinicianName} access your medical records for 7 days.',
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx, false),
            child: Text(fr ? 'Annuler' : 'Cancel'),
          ),
          FilledButton(
            onPressed: () => Navigator.pop(ctx, true),
            child: Text(fr ? 'Partager' : 'Share'),
          ),
        ],
      ),
    );
    if (confirmed != true || !mounted) return;
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await ref.read(walletProvider.notifier).shareConsentInThread(
            clinicianId: _thread!.clinicianId,
          );
      await _load();
      if (!mounted) return;
      setState(() => _busy = false);
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(
            fr
                ? 'Code d\'accès partagé avec ${_thread!.clinicianName}'
                : 'Access code shared with ${_thread!.clinicianName}',
          ),
        ),
      );
    } catch (error) {
      if (!mounted) return;
      setState(() {
        _busy = false;
        _error = '$error'.replaceFirst('Exception: ', '');
      });
    }
  }

  /// Answer an appointment reminder: confirm attendance, or propose another
  /// time (the visit goes back to negotiation with the doctor).
  Future<void> _answerReminder(ThreadMessage message, String action) async {
    final appointmentId = message.meta['appointmentId'] as String? ?? '';
    if (appointmentId.isEmpty || _busy) return;
    final fr = _fr;
    String? when;
    if (action == 'reschedule') {
      final today = doualaToday();
      final day = await showDatePicker(
        context: context,
        initialDate: today.add(const Duration(days: 1)),
        firstDate: today,
        lastDate: today.add(const Duration(days: 180)),
        helpText: fr ? 'Proposer un autre jour' : 'Suggest another day',
      );
      if (day == null || !mounted) return;
      final time = await showTimePicker(
        context: context,
        initialTime: const TimeOfDay(hour: 9, minute: 0),
        helpText: fr ? 'Proposer un autre horaire' : 'Suggest another time',
      );
      if (time == null || !mounted) return;
      when = doualaWallClock(
        DateTime(day.year, day.month, day.day, time.hour, time.minute),
      );
    }
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await ref
          .read(walletProvider.notifier)
          .apiForCompanion
          .respondToAppointment(
            appointmentId: appointmentId,
            action: action,
            when: when,
          );
      await _load();
      if (!mounted) return;
      setState(() => _busy = false);
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(
            action == 'confirm'
                ? (fr
                      ? 'Présence confirmée. Votre médecin est prévenu.'
                      : 'Attendance confirmed. Your doctor has been told.')
                : (fr
                      ? 'Nouvel horaire proposé à votre médecin.'
                      : 'New time proposed to your doctor.'),
          ),
        ),
      );
    } catch (error) {
      if (!mounted) return;
      setState(() {
        _busy = false;
        _error = '$error'.replaceFirst('Exception: ', '');
      });
    }
  }

  Future<void> _openSurvey(ThreadMessage message) async {
    if (!message.surveyPending) return;
    final submitted = await showModalBottomSheet<bool>(
      context: context,
      isScrollControlled: true,
      backgroundColor: AppColors.cream,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(24)),
      ),
      builder: (context) {
        return _SurveyFillSheet(
          message: message,
          french: _fr,
          onSubmit: (answers) async {
            await ref
                .read(walletProvider.notifier)
                .submitSurvey(surveyMessageId: message.id, answers: answers);
          },
        );
      },
    );
    if (submitted == true && mounted) {
      await _load();
    }
  }

  Color _bubbleColor(ThreadMessage message, bool mine) {
    if (message.isSurvey || message.isSurveyResponse) {
      return AppColors.mintSoft;
    }
    if (message.isAvailability) return AppColors.mintSoft;
    if (message.isReminder) return AppColors.goldSoft;
    if (message.meta['type'] == 'consent-share') return AppColors.mintSoft;
    return mine ? AppColors.forest : Colors.white;
  }

  Color _bubbleBorder(ThreadMessage message, bool mine) {
    if (message.isSurvey ||
        message.isSurveyResponse ||
        message.isAvailability ||
        message.isReminder ||
        message.meta['type'] == 'consent-share') {
      return AppColors.forest.withValues(alpha: 0.25);
    }
    return mine ? AppColors.forest : AppColors.line;
  }

  Widget _buildClinicianAvatar() {
    final photoUrl = _thread?.clinicianPhotoUrl ?? '';
    if (photoUrl.isEmpty) {
      return CircleAvatar(
        radius: 20,
        backgroundColor: AppColors.infoSoft,
        child: const Icon(Icons.person_rounded, color: AppColors.forest, size: 22),
      );
    }
    final baseUrl = ref.read(walletProvider).apiBaseUrl;
    final fullUrl = photoUrl.startsWith('http') ? photoUrl : '$baseUrl$photoUrl';
    return CircleAvatar(
      radius: 20,
      backgroundColor: AppColors.infoSoft,
      backgroundImage: NetworkImage(fullUrl),
    );
  }

  String _surveyTitle(ThreadMessage message) {
    if (_fr) {
      final fr = message.meta['formTitleFr'] as String?;
      if (fr != null && fr.isNotEmpty) return fr;
    }
    return message.meta['formTitle'] as String? ??
        (_fr ? 'Questionnaire' : 'Survey');
  }

  @override
  Widget build(BuildContext context) {
    final title =
        _thread?.clinicianName ?? (_fr ? 'Conversation' : 'Conversation');
    final negotiation = _negotiation;
    final proposedByDoctor = negotiation?.proposedBy == 'clinician';
    final negotiationWhen = negotiation == null
        ? ''
        : DateFormat(
            'd MMM yyyy · HH:mm',
            _fr ? 'fr' : 'en',
          ).format(doualaDisplay(negotiation.when));

    return Scaffold(
      body: SambaBackground(
        child: SafeArea(
          child: Column(
            children: [
              Padding(
                padding: const EdgeInsets.fromLTRB(20, 12, 20, 8),
                child: Row(
                  children: [
                    Pressable(
                      onTap: () => context.go('/messages'),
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
                    const SizedBox(width: 12),
                    _buildClinicianAvatar(),
                    const SizedBox(width: 10),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            title,
                            style: GoogleFonts.fraunces(
                              fontSize: 22,
                              fontWeight: FontWeight.w600,
                              color: AppColors.ink,
                            ),
                          ),
                          if (_thread != null)
                            Text(
                              [
                                context.l10n.specialtyLabel(
                                  _thread!.clinicianSpecialty,
                                ),
                                context.l10n.facilityLabel(
                                  _thread!.clinicianFacility,
                                ),
                              ].where((part) => part.trim().isNotEmpty).join(' · '),
                              style: GoogleFonts.manrope(
                                color: AppColors.muted,
                                fontWeight: FontWeight.w600,
                                fontSize: 12.5,
                              ),
                            ),
                        ],
                      ),
                    ),
                  ],
                ),
              ),
              if (negotiation != null && negotiation.isNegotiating)
                Padding(
                  padding: const EdgeInsets.fromLTRB(20, 0, 20, 8),
                  child: SambaCard(
                    padding: const EdgeInsets.all(14),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          _fr
                              ? 'Négociation de disponibilité'
                              : 'Availability negotiation',
                          style: GoogleFonts.manrope(
                            fontWeight: FontWeight.w800,
                            color: AppColors.forest,
                          ),
                        ),
                        const SizedBox(height: 4),
                        Text(
                          !proposedByDoctor
                              ? (_fr
                                    ? 'Horaire souhaité : $negotiationWhen. Votre demande a été envoyée au médecin. Vous pouvez proposer un autre créneau.'
                                    : 'Requested time: $negotiationWhen. Your request was sent to the doctor. You can suggest another slot.')
                              : (_fr
                                    ? 'Horaire proposé : $negotiationWhen. Acceptez cet horaire, échangez avec votre médecin ou proposez un autre créneau.'
                                    : 'Proposed time: $negotiationWhen. Accept this time, chat with your doctor to agree, or suggest another slot.'),
                          style: GoogleFonts.manrope(
                            color: AppColors.muted,
                            height: 1.4,
                            fontWeight: FontWeight.w600,
                          ),
                        ),
                        const SizedBox(height: 10),
                        Wrap(
                          spacing: 8,
                          runSpacing: 8,
                          children: [
                            if (proposedByDoctor)
                              FilledButton.icon(
                                onPressed: _busy ? null : _acceptProposal,
                                icon: const Icon(Icons.check_rounded, size: 18),
                                label: Text(
                                  _fr
                                      ? 'Accepter cet horaire'
                                      : 'Accept this time',
                                ),
                              ),
                            OutlinedButton.icon(
                              onPressed: _busy ? null : _proposeAlternate,
                              icon: const Icon(
                                Icons.schedule_rounded,
                                size: 18,
                              ),
                              label: Text(
                                _fr
                                    ? 'Proposer un autre horaire'
                                    : 'Suggest another time',
                              ),
                            ),
                          ],
                        ),
                      ],
                    ),
                  ),
                ),
              Expanded(
                child: _loading
                    ? const Center(child: CircularProgressIndicator())
                    : ListView.builder(
                        controller: _scroll,
                        padding: const EdgeInsets.fromLTRB(20, 8, 20, 12),
                        itemCount: _messages.length,
                        itemBuilder: (context, index) {
                          final message = _messages[index];
                          final mine = message.fromPatient;
                          final special =
                              message.isAvailability ||
                              message.isReminder ||
                              message.isSurvey ||
                              message.isSurveyResponse ||
                              message.meta['type'] == 'consent-share';
                          final inkOnSpecialOrTheirs = !mine || special;
                          return Align(
                            alignment: mine
                                ? Alignment.centerRight
                                : Alignment.centerLeft,
                            child: Container(
                              margin: const EdgeInsets.only(bottom: 10),
                              padding: const EdgeInsets.symmetric(
                                horizontal: 14,
                                vertical: 12,
                              ),
                              constraints: BoxConstraints(
                                maxWidth:
                                    MediaQuery.sizeOf(context).width *
                                    (message.isSurvey ? 0.9 : 0.78),
                              ),
                              decoration: BoxDecoration(
                                color: _bubbleColor(message, mine),
                                borderRadius: BorderRadius.circular(18),
                                border: Border.all(
                                  color: _bubbleBorder(message, mine),
                                ),
                              ),
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  if (message.isAvailability)
                                    Padding(
                                      padding: const EdgeInsets.only(bottom: 4),
                                      child: Text(
                                        _fr ? 'Disponibilité' : 'Availability',
                                        style: GoogleFonts.manrope(
                                          color: AppColors.forest,
                                          fontWeight: FontWeight.w800,
                                          fontSize: 11,
                                        ),
                                      ),
                                    ),
                                  if (message.isReminder)
                                    Padding(
                                      padding: const EdgeInsets.only(bottom: 4),
                                      child: Row(
                                        mainAxisSize: MainAxisSize.min,
                                        children: [
                                          const Icon(
                                            Icons.notifications_active_outlined,
                                            size: 14,
                                            color: AppColors.forest,
                                          ),
                                          const SizedBox(width: 4),
                                          Text(
                                            _fr
                                                ? 'RAPPEL DE RENDEZ-VOUS'
                                                : 'APPOINTMENT REMINDER',
                                            style: GoogleFonts.manrope(
                                              color: AppColors.forest,
                                              fontWeight: FontWeight.w800,
                                              fontSize: 11,
                                            ),
                                          ),
                                        ],
                                      ),
                                    ),
                                  if (message.isSurvey)
                                    Padding(
                                      padding: const EdgeInsets.only(bottom: 4),
                                      child: Text(
                                        _fr ? 'QUESTIONNAIRE' : 'SURVEY',
                                        style: GoogleFonts.manrope(
                                          color: AppColors.forest,
                                          fontWeight: FontWeight.w800,
                                          fontSize: 11,
                                        ),
                                      ),
                                    ),
                                  if (message.isSurveyResponse)
                                    Padding(
                                      padding: const EdgeInsets.only(bottom: 4),
                                      child: Text(
                                        _fr
                                            ? 'RÉPONSES AU QUESTIONNAIRE'
                                            : 'SURVEY ANSWERS',
                                        style: GoogleFonts.manrope(
                                          color: AppColors.forest,
                                          fontWeight: FontWeight.w800,
                                          fontSize: 11,
                                        ),
                                      ),
                                    ),
                                  if (message.isSurvey) ...[
                                    Text(
                                      _surveyTitle(message),
                                      style: GoogleFonts.manrope(
                                        color: AppColors.ink,
                                        height: 1.35,
                                        fontWeight: FontWeight.w800,
                                        fontSize: 15,
                                      ),
                                    ),
                                    const SizedBox(height: 4),
                                    Text(
                                      message.surveyPending
                                          ? (_fr
                                                ? 'Votre médecin demande ces informations pour mieux comprendre votre problème.'
                                                : 'Your doctor asked for these details to better understand your problem.')
                                          : (_fr
                                                ? 'Questionnaire rempli. Merci.'
                                                : 'Survey completed. Thank you.'),
                                      style: GoogleFonts.manrope(
                                        color: AppColors.muted,
                                        height: 1.4,
                                        fontWeight: FontWeight.w600,
                                      ),
                                    ),
                                    if (message.surveyPending) ...[
                                      const SizedBox(height: 10),
                                      FilledButton.icon(
                                        onPressed: _busy
                                            ? null
                                            : () => _openSurvey(message),
                                        icon: const Icon(
                                          Icons.assignment_outlined,
                                          size: 18,
                                        ),
                                        label: Text(
                                          _fr
                                              ? 'Remplir le questionnaire'
                                              : 'Fill survey',
                                        ),
                                      ),
                                    ],
                                  ] else if (message.meta['type'] == 'consent-share') ...[
                                    Row(
                                      mainAxisSize: MainAxisSize.min,
                                      children: [
                                        const Icon(Icons.vpn_key_rounded, size: 14, color: AppColors.forest),
                                        const SizedBox(width: 4),
                                        Text(
                                          _fr ? 'CODE D\'ACCÈS PARTAGÉ' : 'ACCESS CODE SHARED',
                                          style: GoogleFonts.manrope(
                                            color: AppColors.forest,
                                            fontWeight: FontWeight.w800,
                                            fontSize: 11,
                                          ),
                                        ),
                                      ],
                                    ),
                                    const SizedBox(height: 4),
                                    Text(
                                      message.meta['shareCode'] as String? ?? message.body,
                                      style: GoogleFonts.manrope(
                                        color: AppColors.forest,
                                        fontWeight: FontWeight.w800,
                                        fontSize: 18,
                                        letterSpacing: 1,
                                      ),
                                    ),
                                    const SizedBox(height: 4),
                                    Text(
                                      _fr
                                          ? 'Votre médecin peut utiliser ce code pour se connecter à votre dossier.'
                                          : 'Your doctor can use this code to connect to your records.',
                                      style: GoogleFonts.manrope(
                                        color: AppColors.muted,
                                        fontWeight: FontWeight.w600,
                                        fontSize: 12,
                                        height: 1.3,
                                      ),
                                    ),
                                  ] else
                                    Text(
                                      message.body,
                                      style: GoogleFonts.manrope(
                                        color: inkOnSpecialOrTheirs
                                            ? AppColors.ink
                                            : Colors.white,
                                        height: 1.4,
                                        fontWeight: FontWeight.w600,
                                      ),
                                    ),
                                  if (message.reminderOpen) ...[
                                    const SizedBox(height: 10),
                                    Wrap(
                                      spacing: 8,
                                      runSpacing: 8,
                                      children: [
                                        FilledButton.icon(
                                          onPressed: _busy
                                              ? null
                                              : () => _answerReminder(
                                                  message,
                                                  'confirm',
                                                ),
                                          icon: const Icon(
                                            Icons.check_rounded,
                                            size: 18,
                                          ),
                                          label: Text(
                                            _fr ? 'Confirmer' : 'Confirm',
                                          ),
                                        ),
                                        OutlinedButton.icon(
                                          onPressed: _busy
                                              ? null
                                              : () => _answerReminder(
                                                  message,
                                                  'reschedule',
                                                ),
                                          icon: const Icon(
                                            Icons.schedule_rounded,
                                            size: 18,
                                          ),
                                          label: Text(
                                            _fr
                                                ? 'Proposer un autre horaire'
                                                : 'Propose another time',
                                          ),
                                        ),
                                      ],
                                    ),
                                  ] else if (message.isReminder) ...[
                                    const SizedBox(height: 6),
                                    Text(
                                      message.reminderResponse == 'confirmed'
                                          ? (_fr
                                                ? '✓ Présence confirmée'
                                                : '✓ Attendance confirmed')
                                          : message.reminderResponse.isNotEmpty
                                          ? (_fr
                                                ? 'Nouvel horaire proposé'
                                                : 'New time proposed')
                                          : message.reminderState == 'cancelled'
                                          ? (_fr
                                                ? 'Ce rendez-vous a été annulé.'
                                                : 'This visit was cancelled.')
                                          : message.reminderState == 'moved'
                                          ? (_fr
                                                ? 'Ce rendez-vous a changé d\'horaire.'
                                                : 'This visit has a new time.')
                                          : (_fr
                                                ? 'Ce rendez-vous est passé.'
                                                : 'This visit has passed.'),
                                      style: GoogleFonts.manrope(
                                        color: AppColors.forest,
                                        fontWeight: FontWeight.w800,
                                      ),
                                    ),
                                  ],
                                  const SizedBox(height: 6),
                                  Text(
                                    DateFormat(
                                      'd MMM HH:mm',
                                      _fr ? 'fr' : 'en',
                                    ).format(
                                      doualaDisplay(message.createdAt),
                                    ),
                                    style: GoogleFonts.manrope(
                                      color: inkOnSpecialOrTheirs
                                          ? AppColors.muted
                                          : Colors.white.withValues(
                                              alpha: 0.75,
                                            ),
                                      fontSize: 11,
                                      fontWeight: FontWeight.w700,
                                    ),
                                  ),
                                ],
                              ),
                            ),
                          );
                        },
                      ),
              ),
              if (_error != null)
                Padding(
                  padding: const EdgeInsets.symmetric(horizontal: 20),
                  child: Text(
                    _error!,
                    style: GoogleFonts.manrope(
                      color: AppColors.danger,
                      fontWeight: FontWeight.w700,
                    ),
                  ),
                ),
              Padding(
                padding: const EdgeInsets.fromLTRB(16, 8, 16, 16),
                child: Row(
                  children: [
                    IconButton(
                      onPressed: _busy ? null : _shareConsent,
                      icon: const Icon(Icons.vpn_key_rounded, size: 22),
                      tooltip: _fr ? 'Partager code d\'accès' : 'Share access code',
                      style: IconButton.styleFrom(
                        foregroundColor: AppColors.forest,
                      ),
                    ),
                    const SizedBox(width: 4),
                    Expanded(
                      child: TextField(
                        controller: _body,
                        minLines: 1,
                        maxLines: 4,
                        textCapitalization: TextCapitalization.sentences,
                        decoration: InputDecoration(
                          hintText: _fr
                              ? 'Écrire un message…'
                              : 'Write a message…',
                        ),
                      ),
                    ),
                    const SizedBox(width: 10),
                    IconButton.filled(
                      onPressed: _busy ? null : _send,
                      icon: _busy
                          ? const SizedBox(
                              width: 18,
                              height: 18,
                              child: CircularProgressIndicator(strokeWidth: 2),
                            )
                          : const Icon(Icons.send_rounded),
                    ),
                  ],
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _SurveyFillSheet extends StatefulWidget {
  const _SurveyFillSheet({
    required this.message,
    required this.french,
    required this.onSubmit,
  });

  final ThreadMessage message;
  final bool french;
  final Future<void> Function(Map<String, dynamic> answers) onSubmit;

  @override
  State<_SurveyFillSheet> createState() => _SurveyFillSheetState();
}

class _SurveyFillSheetState extends State<_SurveyFillSheet> {
  final Map<String, dynamic> _answers = {};
  final Map<String, TextEditingController> _textControllers = {};
  var _busy = false;
  String? _error;

  List<Map<String, dynamic>> get _questions {
    final raw = widget.message.meta['questions'];
    if (raw is! List) return const [];
    return [
      for (final item in raw)
        if (item is Map) Map<String, dynamic>.from(item),
    ];
  }

  @override
  void initState() {
    super.initState();
    for (final question in _questions) {
      final id = question['id'] as String? ?? '';
      final type = question['type'] as String? ?? 'text';
      if (id.isEmpty) continue;
      if (type == 'multi') {
        _answers[id] = <String>[];
      } else if (type == 'text') {
        // Report D12: a scale stays unanswered until the patient moves it, so
        // an untouched slider is never submitted as a real symptom score.
        _textControllers[id] = TextEditingController();
      }
    }
  }

  @override
  void dispose() {
    for (final controller in _textControllers.values) {
      controller.dispose();
    }
    super.dispose();
  }

  String _label(Map<String, dynamic> item) {
    if (widget.french) {
      final fr = item['labelFr'] as String?;
      if (fr != null && fr.isNotEmpty) return fr;
    }
    return item['label'] as String? ?? '';
  }

  String _title() {
    if (widget.french) {
      final fr = widget.message.meta['formTitleFr'] as String?;
      if (fr != null && fr.isNotEmpty) return fr;
    }
    return widget.message.meta['formTitle'] as String? ??
        (widget.french ? 'Questionnaire' : 'Survey');
  }

  Future<void> _submit() async {
    final payload = <String, dynamic>{};
    for (final question in _questions) {
      final id = question['id'] as String? ?? '';
      final type = question['type'] as String? ?? 'text';
      final required = question['required'] == true;
      if (id.isEmpty) continue;
      if (type == 'text') {
        final text = _textControllers[id]?.text.trim() ?? '';
        if (required && text.isEmpty) {
          setState(() {
            _error = widget.french
                ? 'Réponse requise : ${_label(question)}'
                : 'Answer required: ${_label(question)}';
          });
          return;
        }
        payload[id] = text;
      } else if (type == 'multi') {
        final list = List<String>.from(_answers[id] as List? ?? const []);
        if (required && list.isEmpty) {
          setState(() {
            _error = widget.french
                ? 'Réponse requise : ${_label(question)}'
                : 'Answer required: ${_label(question)}';
          });
          return;
        }
        payload[id] = list;
      } else if (type == 'single') {
        final value = _answers[id] as String?;
        if (required && (value == null || value.isEmpty)) {
          setState(() {
            _error = widget.french
                ? 'Réponse requise : ${_label(question)}'
                : 'Answer required: ${_label(question)}';
          });
          return;
        }
        payload[id] = value;
      } else if (type == 'scale') {
        final value = _answers[id] as num?;
        if (required && value == null) {
          setState(() {
            _error = widget.french
                ? 'Réponse requise : ${_label(question)}'
                : 'Answer required: ${_label(question)}';
          });
          return;
        }
        payload[id] = value;
      } else {
        payload[id] = _answers[id];
      }
    }
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await widget.onSubmit(payload);
      if (!mounted) return;
      Navigator.of(context).pop(true);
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
    final bottom = MediaQuery.viewInsetsOf(context).bottom;
    return Padding(
      padding: EdgeInsets.fromLTRB(20, 16, 20, 20 + bottom),
      child: SizedBox(
        height: MediaQuery.sizeOf(context).height * 0.85,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Center(
              child: Container(
                width: 42,
                height: 4,
                margin: const EdgeInsets.only(bottom: 14),
                decoration: BoxDecoration(
                  color: AppColors.line,
                  borderRadius: BorderRadius.circular(999),
                ),
              ),
            ),
            Text(
              _title(),
              style: GoogleFonts.fraunces(
                fontSize: 24,
                fontWeight: FontWeight.w600,
                color: AppColors.ink,
              ),
            ),
            const SizedBox(height: 6),
            Text(
              widget.french
                  ? 'Répondez aux questions pour aider votre médecin.'
                  : 'Answer the questions to help your doctor.',
              style: GoogleFonts.manrope(
                color: AppColors.muted,
                fontWeight: FontWeight.w600,
              ),
            ),
            const SizedBox(height: 14),
            Expanded(
              child: ListView(
                children: [
                  for (final question in _questions) ...[
                    Text(
                      _label(question),
                      style: GoogleFonts.manrope(
                        fontWeight: FontWeight.w800,
                        color: AppColors.ink,
                      ),
                    ),
                    const SizedBox(height: 8),
                    _buildQuestion(question),
                    const SizedBox(height: 18),
                  ],
                ],
              ),
            ),
            if (_error != null) ...[
              Text(
                _error!,
                style: GoogleFonts.manrope(
                  color: AppColors.danger,
                  fontWeight: FontWeight.w700,
                ),
              ),
              const SizedBox(height: 8),
            ],
            FilledButton(
              onPressed: _busy ? null : _submit,
              child: Text(
                _busy
                    ? (widget.french ? 'Envoi…' : 'Sending…')
                    : (widget.french
                          ? 'Envoyer les réponses'
                          : 'Submit answers'),
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildQuestion(Map<String, dynamic> question) {
    final id = question['id'] as String? ?? '';
    final type = question['type'] as String? ?? 'text';
    final options = [
      for (final item in question['options'] as List? ?? const [])
        if (item is Map) Map<String, dynamic>.from(item),
    ];

    if (type == 'text') {
      return TextField(
        controller: _textControllers[id],
        minLines: 2,
        maxLines: 4,
        textCapitalization: TextCapitalization.sentences,
        decoration: InputDecoration(
          hintText: widget.french ? 'Votre réponse' : 'Your answer',
        ),
      );
    }

    if (type == 'scale') {
      final min = (question['min'] as num?)?.toDouble() ?? 0;
      final max = (question['max'] as num?)?.toDouble() ?? 10;
      final answered = _answers[id] is num;
      final value = answered
          ? (_answers[id] as num).toDouble()
          : min;
      return Column(
        children: [
          Slider(
            value: value.clamp(min, max),
            min: min,
            max: max,
            divisions: (max - min).round().clamp(1, 20),
            label: answered ? value.round().toString() : null,
            onChanged: (next) => setState(() => _answers[id] = next.round()),
          ),
          Text(
            answered
                ? '${value.round()}'
                : (widget.french ? 'Non répondu' : 'Not answered'),
            style: GoogleFonts.manrope(
              fontWeight: FontWeight.w800,
              color: answered ? null : AppColors.muted,
            ),
          ),
        ],
      );
    }

    if (type == 'multi') {
      final selected = List<String>.from(_answers[id] as List? ?? const []);
      return Column(
        children: [
          for (final option in options)
            CheckboxListTile(
              contentPadding: EdgeInsets.zero,
              value: selected.contains(option['id']),
              title: Text(
                _label(option),
                style: GoogleFonts.manrope(fontWeight: FontWeight.w600),
              ),
              onChanged: (checked) {
                setState(() {
                  final next = [...selected];
                  final optionId = option['id'] as String? ?? '';
                  if (checked == true) {
                    if (!next.contains(optionId)) next.add(optionId);
                  } else {
                    next.remove(optionId);
                  }
                  _answers[id] = next;
                });
              },
            ),
        ],
      );
    }

    final selected = _answers[id] as String?;
    return Column(
      children: [
        for (final option in options)
          ListTile(
            contentPadding: EdgeInsets.zero,
            leading: Icon(
              selected == (option['id'] as String? ?? '')
                  ? Icons.radio_button_checked_rounded
                  : Icons.radio_button_off_rounded,
              color: AppColors.forest,
            ),
            title: Text(
              _label(option),
              style: GoogleFonts.manrope(fontWeight: FontWeight.w600),
            ),
            onTap: () =>
                setState(() => _answers[id] = option['id'] as String? ?? ''),
          ),
      ],
    );
  }
}
