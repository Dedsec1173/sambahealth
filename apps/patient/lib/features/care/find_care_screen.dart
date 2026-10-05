import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:google_fonts/google_fonts.dart';

import '../../core/state/session.dart';
import '../../core/theme/app_colors.dart';
import '../../core/widgets/motion.dart';
import '../../core/widgets/widgets.dart';
import '../../data/models/models.dart';

class FindCareScreen extends ConsumerStatefulWidget {
  const FindCareScreen({super.key});

  @override
  ConsumerState<FindCareScreen> createState() => _FindCareScreenState();
}

class _FindCareScreenState extends ConsumerState<FindCareScreen> {
  final _search = TextEditingController();
  List<CareFacility> _facilities = const [];
  List<ClinicianProfile> _doctors = const [];
  String _kind = '';
  var _loading = true;
  String? _error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    _search.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final query = _search.text.trim();
      final facilities = await ref.read(walletProvider.notifier).searchFacilities(
            query: query,
            kind: _kind,
          );
      final doctors = await ref.read(walletProvider.notifier).searchDoctors(
            query: query,
          );
      if (!mounted) return;
      setState(() {
        _facilities = facilities;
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

  @override
  Widget build(BuildContext context) {
    final kinds = const [
      ('', 'All'),
      ('clinic', 'Clinics'),
      ('urgent', 'Urgent'),
      ('hospital', 'Hospitals'),
      ('pharmacy', 'Pharmacy'),
      ('lab', 'Labs'),
    ];

    return Scaffold(
      body: SambaBackground(
        child: SafeArea(
          bottom: false,
          child: ListView(
            padding: const EdgeInsets.fromLTRB(20, 12, 20, 110),
            children: [
              FadeSlideIn(
                child: Row(
                  children: [
                    IconButton(
                      onPressed: () => context.canPop()
                          ? context.pop()
                          : context.go('/wallet'),
                      icon: const Icon(Icons.arrow_back_rounded),
                    ),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            'Find care',
                            style: GoogleFonts.fraunces(
                              fontSize: 26,
                              fontWeight: FontWeight.w600,
                            ),
                          ),
                          Text(
                            'Locations and doctors in your Samba network',
                            style: GoogleFonts.manrope(
                              color: AppColors.muted,
                              fontWeight: FontWeight.w700,
                            ),
                          ),
                        ],
                      ),
                    ),
                  ],
                ),
              ),
              const SizedBox(height: 12),
              FadeSlideIn(
                order: 1,
                child: SambaCard(
                  child: Column(
                    children: [
                      TextField(
                        controller: _search,
                        textInputAction: TextInputAction.search,
                        onSubmitted: (_) => _load(),
                        decoration: InputDecoration(
                          labelText: 'Search specialty, place or doctor',
                          prefixIcon: const Icon(Icons.search_rounded),
                          suffixIcon: IconButton(
                            onPressed: _load,
                            icon: const Icon(Icons.arrow_forward_rounded),
                          ),
                        ),
                      ),
                      const SizedBox(height: 10),
                      Wrap(
                        spacing: 8,
                        runSpacing: 8,
                        children: [
                          for (final item in kinds)
                            ChoiceChip(
                              label: Text(item.$2),
                              selected: _kind == item.$1,
                              onSelected: (_) {
                                setState(() => _kind = item.$1);
                                _load();
                              },
                            ),
                        ],
                      ),
                    ],
                  ),
                ),
              ),
              if (_error != null) ...[
                const SizedBox(height: 10),
                Text(_error!, style: GoogleFonts.manrope(color: AppColors.danger)),
              ],
              const SizedBox(height: 16),
              const FadeSlideIn(order: 2, child: SectionLabel('Locations')),
              const SizedBox(height: 8),
              if (_loading)
                const Padding(
                  padding: EdgeInsets.symmetric(vertical: 24),
                  child: Center(child: CircularProgressIndicator()),
                )
              else if (_facilities.isEmpty)
                SambaCard(
                  child: Text(
                    'No locations match that search.',
                    style: GoogleFonts.manrope(color: AppColors.muted),
                  ),
                )
              else
                for (var i = 0; i < _facilities.length; i++)
                  Padding(
                    padding: const EdgeInsets.only(bottom: 10),
                    child: FadeSlideIn(
                      order: 3 + i,
                      child: SambaCard(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              _facilities[i].name,
                              style: GoogleFonts.manrope(
                                fontWeight: FontWeight.w800,
                                fontSize: 15.5,
                              ),
                            ),
                            const SizedBox(height: 4),
                            Text(
                              '${_facilities[i].specialty} · ${_facilities[i].city}',
                              style: GoogleFonts.manrope(color: AppColors.muted),
                            ),
                            const SizedBox(height: 4),
                            Text(
                              _facilities[i].address,
                              style: GoogleFonts.manrope(fontSize: 13),
                            ),
                            const SizedBox(height: 8),
                            Wrap(
                              spacing: 8,
                              runSpacing: 6,
                              children: [
                                Chip(
                                  label: Text(
                                    _facilities[i].acceptsWalkIn
                                        ? 'Walk-in · ~${_facilities[i].waitMinutes} min'
                                        : 'By appointment',
                                  ),
                                ),
                                Chip(label: Text(_facilities[i].hours)),
                              ],
                            ),
                            if (_facilities[i].kind == 'clinic' ||
                                _facilities[i].kind == 'urgent' ||
                                _facilities[i].kind == 'hospital') ...[
                              const SizedBox(height: 8),
                              FilledButton.tonal(
                                onPressed: () => context.push('/wallet/book'),
                                child: const Text('Book with a doctor'),
                              ),
                            ],
                          ],
                        ),
                      ),
                    ),
                  ),
              const SizedBox(height: 12),
              const SectionLabel('Doctors'),
              const SizedBox(height: 8),
              if (!_loading && _doctors.isEmpty)
                SambaCard(
                  child: Text(
                    'No doctors match that search.',
                    style: GoogleFonts.manrope(color: AppColors.muted),
                  ),
                )
              else
                for (final doctor in _doctors)
                  Padding(
                    padding: const EdgeInsets.only(bottom: 10),
                    child: SambaCard(
                      onTap: () => context.push('/wallet/book'),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            doctor.displayName,
                            style: GoogleFonts.manrope(
                              fontWeight: FontWeight.w800,
                            ),
                          ),
                          const SizedBox(height: 4),
                          Text(
                            '${doctor.specialty} · ${doctor.facility}',
                            style: GoogleFonts.manrope(color: AppColors.muted),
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
