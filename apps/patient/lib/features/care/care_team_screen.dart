import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:google_fonts/google_fonts.dart';

import '../../core/l10n/l10n_ext.dart';
import '../../core/state/session.dart';
import '../../core/theme/app_colors.dart';
import '../../core/widgets/motion.dart';
import '../../core/widgets/widgets.dart';
import '../../data/models/models.dart';

class CareTeamScreen extends ConsumerStatefulWidget {
  const CareTeamScreen({super.key});

  @override
  ConsumerState<CareTeamScreen> createState() => _CareTeamScreenState();
}

class _CareTeamScreenState extends ConsumerState<CareTeamScreen> {
  List<ClinicianProfile> _team = const [];
  var _loading = true;
  String? _error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final team = await ref.read(walletProvider.notifier).fetchCareTeam();
      if (!mounted) return;
      setState(() {
        _team = team;
        _loading = false;
      });
    } catch (error) {
      if (!mounted) return;
      final cached = ref.read(walletProvider).careTeam;
      setState(() {
        _team = cached;
        _loading = false;
        _error = cached.isEmpty ? context.l10n.friendlyError(error) : null;
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final l10n = context.l10n;
    return Scaffold(
      body: SambaBackground(
        child: SafeArea(
          bottom: false,
          child: RefreshIndicator(
            onRefresh: _load,
            child: ListView(
              physics: const AlwaysScrollableScrollPhysics(),
              padding: const EdgeInsets.fromLTRB(20, 12, 20, 110),
              children: [
                FadeSlideIn(
                  child: ScreenHeader(
                    title: l10n.menuCareTeamTitle,
                    subtitle: l10n.hubCareTeamSubtitle,
                    onBack: () => context.canPop()
                        ? context.pop()
                        : context.go('/wallet'),
                  ),
                ),
                const SizedBox(height: 14),
                if (_loading)
                  const Center(child: CircularProgressIndicator())
                else if (_error != null)
                  ErrorBanner(message: _error!, hint: l10n.errorBannerHint)
                else if (_team.isEmpty)
                  SambaCard(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          l10n.noCareTeamYet,
                          style: GoogleFonts.manrope(fontWeight: FontWeight.w800),
                        ),
                        const SizedBox(height: 8),
                        Text(
                          l10n.noCareTeamHint,
                          style: GoogleFonts.manrope(color: AppColors.muted),
                        ),
                        const SizedBox(height: 12),
                        FilledButton(
                          onPressed: () => context.go('/consent'),
                          child: Text(l10n.createShareCode),
                        ),
                      ],
                    ),
                  )
                else
                  for (var i = 0; i < _team.length; i++)
                    Padding(
                      padding: const EdgeInsets.only(bottom: 10),
                      child: FadeSlideIn(
                        order: 1 + i,
                        child: SambaCard(
                          accent: AppColors.forest,
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                _team[i].displayName,
                                style: GoogleFonts.manrope(
                                  fontWeight: FontWeight.w800,
                                  fontSize: 16,
                                ),
                              ),
                              const SizedBox(height: 4),
                              Text(
                                [
                                  l10n.specialtyLabel(_team[i].specialty),
                                  l10n.facilityLabel(_team[i].facility),
                                ].where((part) => part.trim().isNotEmpty).join(' · '),
                                style: GoogleFonts.manrope(color: AppColors.muted),
                              ),
                              if (_team[i].relationship.isNotEmpty) ...[
                                const SizedBox(height: 6),
                                Text(
                                  l10n.relationshipLabel(_team[i].relationship),
                                  style: GoogleFonts.manrope(
                                    fontWeight: FontWeight.w700,
                                    fontSize: 13,
                                  ),
                                ),
                              ],
                              const SizedBox(height: 12),
                              Row(
                                children: [
                                  Expanded(
                                    child: OutlinedButton(
                                      onPressed: () =>
                                          context.push('/messages/new'),
                                      child: Text(l10n.messageDoctor),
                                    ),
                                  ),
                                  const SizedBox(width: 10),
                                  Expanded(
                                    child: FilledButton(
                                      onPressed: () =>
                                          context.push('/wallet/book'),
                                      child: Text(l10n.bookVisitShort),
                                    ),
                                  ),
                                ],
                              ),
                            ],
                          ),
                        ),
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
