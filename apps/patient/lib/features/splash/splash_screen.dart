import 'dart:math' as math;
import 'dart:ui';

import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:google_fonts/google_fonts.dart';

import '../../core/theme/app_colors.dart';
import '../../core/widgets/motion.dart';
import '../../core/widgets/widgets.dart';

class SplashScreen extends StatefulWidget {
  const SplashScreen({super.key});

  @override
  State<SplashScreen> createState() => _SplashScreenState();
}

class _SplashScreenState extends State<SplashScreen>
    with TickerProviderStateMixin {
  late final AnimationController _intro = AnimationController(
    vsync: this,
    duration: const Duration(milliseconds: 1600),
  );
  late final AnimationController _ring = AnimationController(
    vsync: this,
    duration: const Duration(milliseconds: 2400),
  )..repeat();

  @override
  void initState() {
    super.initState();
    _intro.forward();
    Future<void>.delayed(const Duration(milliseconds: 2400), () {
      if (mounted) context.go('/wallet');
    });
  }

  @override
  void dispose() {
    _intro.dispose();
    _ring.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final mark = CurvedAnimation(
      parent: _intro,
      curve: const Interval(0, 0.55, curve: Curves.easeOutBack),
    );
    final text = CurvedAnimation(
      parent: _intro,
      curve: const Interval(0.28, 0.85, curve: Curves.easeOutCubic),
    );
    final bar = CurvedAnimation(
      parent: _intro,
      curve: const Interval(0.55, 1, curve: Curves.easeOutCubic),
    );

    return SambaBackground(
      hero: true,
      child: SafeArea(
        child: Center(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              AnimatedBuilder(
                animation: Listenable.merge([mark, _ring]),
                builder: (context, child) {
                  final breath = 0.92 + 0.08 * math.sin(_ring.value * math.pi * 2);
                  return Transform.scale(
                    scale: mark.value * breath,
                    child: Opacity(
                      opacity: mark.value.clamp(0.0, 1.0),
                      child: Stack(
                        alignment: Alignment.center,
                        children: [
                          GlowPulse(
                            min: 0.25,
                            max: 0.7,
                            child: Container(
                              width: 148,
                              height: 148,
                              decoration: BoxDecoration(
                                shape: BoxShape.circle,
                                color: AppColors.gold.withValues(alpha: 0.18),
                              ),
                            ),
                          ),
                          BackdropFilter(
                            filter: ImageFilter.blur(sigmaX: 0.2, sigmaY: 0.2),
                            child: const SambaMark(size: 104, ring: true),
                          ),
                        ],
                      ),
                    ),
                  );
                },
              ),
              const SizedBox(height: 30),
              FadeTransition(
                opacity: text,
                child: SlideTransition(
                  position: Tween<Offset>(
                    begin: const Offset(0, 0.18),
                    end: Offset.zero,
                  ).animate(text),
                  child: Column(
                    children: [
                      Text(
                        'Samba Health',
                        style: GoogleFonts.fraunces(
                          color: Colors.white,
                          fontSize: 36,
                          fontWeight: FontWeight.w600,
                          letterSpacing: -0.8,
                        ),
                      ),
                      const SizedBox(height: 12),
                      const SambaQuote(),
                    ],
                  ),
                ),
              ),
              const SizedBox(height: 44),
              FadeTransition(
                opacity: bar,
                child: SizedBox(
                  width: 132,
                  child: ClipRRect(
                    borderRadius: BorderRadius.circular(99),
                    child: LinearProgressIndicator(
                      minHeight: 4,
                      backgroundColor: Colors.white.withValues(alpha: 0.16),
                      valueColor: const AlwaysStoppedAnimation(AppColors.gold),
                    ),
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
