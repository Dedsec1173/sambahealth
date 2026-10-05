import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:google_fonts/google_fonts.dart';
import 'package:intl/intl.dart';

import '../../core/state/session.dart';
import '../../core/theme/app_colors.dart';
import '../../core/widgets/motion.dart';
import '../../core/widgets/widgets.dart';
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
      final doctors =
          await ref.read(walletProvider.notifier).searchDoctors(query: query);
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
      await ref.read(walletProvider.notifier).sendMessage(
            body: text,
            clinicianId: doctor.id,
          );
      final threads = await ref.read(walletProvider.notifier).listMessageThreads();
      final match =
          threads.where((item) => item.clinicianId == doctor.id).firstOrNull;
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
                      accent: _selected?.id == doctor.id ? AppColors.forest : null,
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
                                  '${doctor.specialty} · ${doctor.facility}',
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
  var _loading = true;
  var _busy = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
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
      final detail =
          await ref.read(walletProvider.notifier).fetchMessageThread(widget.threadId);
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

  Future<void> _proposeAlternate() async {
    final negotiation = _negotiation;
    if (negotiation == null || !negotiation.isNegotiating) return;
    final now = DateTime.now();
    final day = await showDatePicker(
      context: context,
      initialDate: negotiation.when.isAfter(now)
          ? negotiation.when
          : now.add(const Duration(days: 1)),
      firstDate: DateTime(now.year, now.month, now.day),
      lastDate: now.add(const Duration(days: 180)),
      helpText: 'Suggest another day',
    );
    if (day == null || !mounted) return;
    final time = await showTimePicker(
      context: context,
      initialTime: TimeOfDay.fromDateTime(negotiation.when),
      helpText: 'Suggest another time',
    );
    if (time == null || !mounted) return;
    final when = DateTime(day.year, day.month, day.day, time.hour, time.minute);
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await ref.read(walletProvider.notifier).negotiateAppointment(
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
      await ref.read(walletProvider.notifier).sendMessage(
            body: text,
            threadId: widget.threadId,
            clinicianId: _thread!.clinicianId,
          );
      _body.clear();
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

  @override
  Widget build(BuildContext context) {
    final title = _thread?.clinicianName ?? 'Conversation';
    final negotiation = _negotiation;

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
                              '${_thread!.clinicianSpecialty} · ${_thread!.clinicianFacility}',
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
                          'Availability negotiation',
                          style: GoogleFonts.manrope(
                            fontWeight: FontWeight.w800,
                            color: AppColors.forest,
                          ),
                        ),
                        const SizedBox(height: 4),
                        Text(
                          'Preferred time: ${DateFormat('d MMM yyyy · HH:mm').format(negotiation.when)}. Chat with your doctor to agree, or suggest another slot.',
                          style: GoogleFonts.manrope(
                            color: AppColors.muted,
                            height: 1.4,
                            fontWeight: FontWeight.w600,
                          ),
                        ),
                        const SizedBox(height: 10),
                        OutlinedButton.icon(
                          onPressed: _busy ? null : _proposeAlternate,
                          icon: const Icon(Icons.schedule_rounded, size: 18),
                          label: const Text('Suggest another time'),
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
                                maxWidth: MediaQuery.sizeOf(context).width * 0.78,
                              ),
                              decoration: BoxDecoration(
                                color: message.isAvailability
                                    ? AppColors.mintSoft
                                    : (mine ? AppColors.forest : Colors.white),
                                borderRadius: BorderRadius.circular(18),
                                border: Border.all(
                                  color: message.isAvailability
                                      ? AppColors.forest.withValues(alpha: 0.25)
                                      : (mine
                                          ? AppColors.forest
                                          : AppColors.line),
                                ),
                              ),
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  if (message.isAvailability)
                                    Padding(
                                      padding: const EdgeInsets.only(bottom: 4),
                                      child: Text(
                                        'Availability',
                                        style: GoogleFonts.manrope(
                                          color: AppColors.forest,
                                          fontWeight: FontWeight.w800,
                                          fontSize: 11,
                                        ),
                                      ),
                                    ),
                                  Text(
                                    message.body,
                                    style: GoogleFonts.manrope(
                                      color: mine && !message.isAvailability
                                          ? Colors.white
                                          : AppColors.ink,
                                      height: 1.4,
                                      fontWeight: FontWeight.w600,
                                    ),
                                  ),
                                  const SizedBox(height: 6),
                                  Text(
                                    DateFormat('d MMM HH:mm')
                                        .format(message.createdAt),
                                    style: GoogleFonts.manrope(
                                      color: mine && !message.isAvailability
                                          ? Colors.white.withValues(alpha: 0.75)
                                          : AppColors.muted,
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
                    Expanded(
                      child: TextField(
                        controller: _body,
                        minLines: 1,
                        maxLines: 4,
                        textCapitalization: TextCapitalization.sentences,
                        decoration: const InputDecoration(
                          hintText: 'Write a message…',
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
