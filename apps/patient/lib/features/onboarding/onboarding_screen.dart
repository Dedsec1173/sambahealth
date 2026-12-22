import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:google_fonts/google_fonts.dart';

import '../../core/state/session.dart';
import '../../core/theme/app_colors.dart';
import '../../core/widgets/widgets.dart';

class OnboardingScreen extends ConsumerStatefulWidget {
  const OnboardingScreen({super.key});

  @override
  ConsumerState<OnboardingScreen> createState() => _OnboardingScreenState();
}

class _OnboardingScreenState extends ConsumerState<OnboardingScreen> {
  final _controller = PageController();
  int _index = 0;

  static const _pages = [
    (
      image: AppImages.onboardingWallet,
      title: 'Your record in your pocket',
      body:
          'Visits, prescriptions, labs and vaccines. A health wallet that stays readable even without a network.',
    ),
    (
      image: AppImages.onboardingConsent,
      title: 'You decide who can access',
      body:
          'Doctor, pharmacist or laboratory. Every access is consented, time-limited and logged.',
    ),
    (
      image: AppImages.onboardingCompanion,
      title: 'A companion that explains',
      body:
          'AI turns medical jargon into plain language. It does not diagnose and it does not replace the clinician.',
    ),
  ];

  void _finish({bool signIn = false}) {
    ref.read(sessionProvider.notifier).completeOnboarding();
    context.go(signIn ? '/login' : '/register');
  }

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final last = _index == _pages.length - 1;

    return Scaffold(
      body: SambaBackground(
        child: SafeArea(
          child: Column(
            children: [
              Padding(
                padding: const EdgeInsets.fromLTRB(20, 8, 12, 0),
                child: Row(
                  children: [
                    const SambaMark(size: 46),
                    const Spacer(),
                    AnimatedOpacity(
                      opacity: last ? 0 : 1,
                      duration: const Duration(milliseconds: 200),
                      child: TextButton(
                        onPressed: last ? null : () => _finish(signIn: true),
                        style: TextButton.styleFrom(
                          foregroundColor: AppColors.forestDeep,
                          backgroundColor: AppColors.mintSoft,
                          padding: const EdgeInsets.symmetric(
                            horizontal: 14,
                            vertical: 10,
                          ),
                        ),
                        child: const Text('Skip'),
                      ),
                    ),
                  ],
                ),
              ),
              Expanded(
                child: PageView.builder(
                  controller: _controller,
                  itemCount: _pages.length,
                  onPageChanged: (value) => setState(() => _index = value),
                  itemBuilder: (context, i) {
                    final page = _pages[i];
                    return Padding(
                      padding: const EdgeInsets.fromLTRB(20, 8, 20, 0),
                      child: Column(
                        children: [
                          Expanded(
                            child: ClipRRect(
                              borderRadius: BorderRadius.circular(28),
                              child: DecoratedBox(
                                decoration: BoxDecoration(
                                  color: AppColors.cream,
                                  boxShadow: AppColors.softShadow,
                                ),
                                child: Image.asset(
                                  page.image,
                                  fit: BoxFit.cover,
                                  width: double.infinity,
                                  semanticLabel: page.title,
                                ),
                              ),
                            ),
                          ),
                          const SizedBox(height: 28),
                          Text(
                            page.title,
                            textAlign: TextAlign.center,
                            style: GoogleFonts.fraunces(
                              fontSize: 28,
                              height: 1.15,
                              fontWeight: FontWeight.w600,
                              color: AppColors.ink,
                              letterSpacing: -0.5,
                            ),
                          ),
                          const SizedBox(height: 12),
                          Text(
                            page.body,
                            textAlign: TextAlign.center,
                            style: GoogleFonts.manrope(
                              fontSize: 15,
                              height: 1.55,
                              color: AppColors.muted,
                            ),
                          ),
                        ],
                      ),
                    );
                  },
                ),
              ),
              const SizedBox(height: 20),
              Row(
                mainAxisAlignment: MainAxisAlignment.center,
                children: List.generate(_pages.length, (i) {
                  final active = i == _index;
                  return AnimatedContainer(
                    duration: const Duration(milliseconds: 260),
                    curve: Curves.easeOut,
                    margin: const EdgeInsets.symmetric(horizontal: 4),
                    height: 8,
                    width: active ? 26 : 8,
                    decoration: BoxDecoration(
                      gradient: active ? AppColors.accentGlow : null,
                      color: active ? AppColors.forest : AppColors.line,
                      borderRadius: BorderRadius.circular(8),
                    ),
                  );
                }),
              ),
              Padding(
                padding: const EdgeInsets.fromLTRB(20, 22, 20, 20),
                child: SizedBox(
                  width: double.infinity,
                  child: FilledButton.icon(
                    onPressed: () {
                      if (!last) {
                        _controller.nextPage(
                          duration: const Duration(milliseconds: 320),
                          curve: Curves.easeOutCubic,
                        );
                        return;
                      }
                      _finish();
                    },
                    icon: Icon(
                      last
                          ? Icons.health_and_safety_rounded
                          : Icons.arrow_forward_rounded,
                      size: 20,
                    ),
                    label: Text(last ? 'Create my wallet' : 'Continue'),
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
