import 'dart:async';
import 'dart:ui';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:google_fonts/google_fonts.dart';

import '../../core/l10n/l10n_ext.dart';
import '../../core/state/session.dart';
import '../../core/theme/app_colors.dart';

class SplashScreen extends ConsumerStatefulWidget {
  const SplashScreen({super.key});

  @override
  ConsumerState<SplashScreen> createState() => _SplashScreenState();
}

class _SplashScreenState extends ConsumerState<SplashScreen>
    with TickerProviderStateMixin {
  late final AnimationController _intro = AnimationController(
    vsync: this,
    duration: const Duration(milliseconds: 1200),
  );
  late final AnimationController _beat = AnimationController(
    vsync: this,
    duration: const Duration(milliseconds: 1280),
  )..repeat();
  late final AnimationController _ecg = AnimationController(
    vsync: this,
    duration: const Duration(milliseconds: 2560),
  )..repeat();

  // Held as a cancellable Timer (not Future.delayed) so leaving the splash early
  // cannot leave a pending timer behind that fires after dispose.
  Timer? _leaveTimer;

  @override
  void initState() {
    super.initState();
    _intro.forward();
    _leaveTimer = Timer(const Duration(milliseconds: 3600), _leave);
  }

  void _leave() {
    if (!mounted) return;
    final session = ref.read(sessionProvider);
    if (session.signedIn) {
      context.go('/wallet');
      return;
    }
    if (!session.onboarded) {
      context.go('/onboarding');
      return;
    }
    if (!session.registered) {
      context.go('/register');
      return;
    }
    context.go('/login');
  }

  @override
  void dispose() {
    _leaveTimer?.cancel();
    _leaveTimer = null;
    _intro.dispose();
    _beat.dispose();
    _ecg.dispose();
    super.dispose();
  }

  double _lubDub(double t) {
    // Clinical lub-dub: strong first beat, softer echo, long rest.
    if (t < 0.11) {
      return Curves.easeOut.transform(t / 0.11);
    }
    if (t < 0.22) {
      return 1 - Curves.easeIn.transform((t - 0.11) / 0.11);
    }
    if (t < 0.32) {
      return 0.62 * Curves.easeOut.transform((t - 0.22) / 0.10);
    }
    if (t < 0.44) {
      return 0.62 * (1 - Curves.easeIn.transform((t - 0.32) / 0.12));
    }
    return 0;
  }

  @override
  Widget build(BuildContext context) {
    final reveal = CurvedAnimation(
      parent: _intro,
      curve: const Interval(0, 0.7, curve: Curves.easeOutCubic),
    );
    final copy = CurvedAnimation(
      parent: _intro,
      curve: const Interval(0.28, 1, curve: Curves.easeOutCubic),
    );

    return Scaffold(
      body: Stack(
        fit: StackFit.expand,
        children: [
          const DecoratedBox(
            decoration: BoxDecoration(gradient: AppColors.heroGradient),
          ),
          AnimatedBuilder(
            animation: _beat,
            builder: (context, child) {
              final pulse = _lubDub(_beat.value);
              return DecoratedBox(
                decoration: BoxDecoration(
                  gradient: RadialGradient(
                    center: const Alignment(0, -0.08),
                    radius: 0.78 + pulse * 0.18,
                    colors: [
                      Colors.white.withValues(alpha: 0.22 + pulse * 0.18),
                      Colors.transparent,
                    ],
                  ),
                ),
              );
            },
          ),
          SafeArea(
            child: Center(
              child: FadeTransition(
                opacity: reveal,
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    AnimatedBuilder(
                      animation: Listenable.merge([_beat, _intro]),
                      builder: (context, child) {
                        final pulse = _lubDub(_beat.value);
                        final scale = (0.9 + reveal.value * 0.1) *
                            (1 + pulse * 0.26);
                        return Transform.scale(
                          scale: scale,
                          child: SizedBox(
                            width: 210,
                            height: 210,
                            child: Stack(
                              alignment: Alignment.center,
                              children: [
                                _HeartbeatHalo(intensity: pulse, size: 210),
                                _HeartbeatHalo(
                                  intensity: pulse,
                                  size: 158,
                                  delaySoft: true,
                                ),
                                const _HeartbeatHeart(size: 108),
                              ],
                            ),
                          ),
                        );
                      },
                    ),
                    const SizedBox(height: 34),
                    FadeTransition(
                      opacity: copy,
                      child: SlideTransition(
                        position: Tween<Offset>(
                          begin: const Offset(0, 0.14),
                          end: Offset.zero,
                        ).animate(copy),
                        child: Column(
                          children: [
                            Text(
                              context.l10n.appTitle,
                              style: GoogleFonts.fraunces(
                                color: Colors.white,
                                fontSize: 38,
                                fontWeight: FontWeight.w600,
                                letterSpacing: -0.8,
                              ),
                            ),
                            const SizedBox(height: 12),
                            Text(
                              context.l10n.splashLoading,
                              textAlign: TextAlign.center,
                              style: GoogleFonts.manrope(
                                color: Colors.white.withValues(alpha: 0.84),
                                fontWeight: FontWeight.w600,
                                fontSize: 15,
                                letterSpacing: 0.15,
                              ),
                            ),
                          ],
                        ),
                      ),
                    ),
                    const SizedBox(height: 42),
                    FadeTransition(
                      opacity: copy,
                      child: SizedBox(
                        width: 260,
                        height: 52,
                        child: AnimatedBuilder(
                          animation: _ecg,
                          builder: (context, child) {
                            return CustomPaint(
                              painter: _EcgPainter(
                                progress: _ecg.value,
                                color: Colors.white.withValues(alpha: 0.95),
                                glow: AppColors.gold,
                              ),
                            );
                          },
                        ),
                      ),
                    ),
                  ],
                ),
              ),
            ),
          ),
        ],
      ),
    );
  }
}

class _HeartbeatHalo extends StatelessWidget {
  const _HeartbeatHalo({
    required this.intensity,
    this.size = 168,
    this.delaySoft = false,
  });

  final double intensity;
  final double size;
  final bool delaySoft;

  @override
  Widget build(BuildContext context) {
    final soft = delaySoft ? intensity * 0.7 : intensity;
    return Container(
      width: size,
      height: size,
      decoration: BoxDecoration(
        shape: BoxShape.circle,
        color: Colors.white.withValues(alpha: 0.06 + soft * 0.1),
        border: Border.all(
          color: Colors.white.withValues(alpha: 0.14 + soft * 0.28),
          width: 1.4,
        ),
        boxShadow: [
          BoxShadow(
            color: AppColors.gold.withValues(alpha: 0.22 + soft * 0.34),
            blurRadius: 40 + soft * 30,
            spreadRadius: soft * 6,
          ),
        ],
      ),
    );
  }
}

class _HeartbeatHeart extends StatelessWidget {
  const _HeartbeatHeart({required this.size});

  final double size;

  @override
  Widget build(BuildContext context) {
    return SizedBox(
      width: size,
      height: size,
      child: Stack(
        alignment: Alignment.center,
        children: [
          Icon(
            Icons.favorite_rounded,
            size: size,
            color: Colors.white.withValues(alpha: 0.2),
          ),
          ClipRect(
            child: BackdropFilter(
              filter: ImageFilter.blur(sigmaX: 0.5, sigmaY: 0.5),
              child: ShaderMask(
                blendMode: BlendMode.srcATop,
                shaderCallback: (bounds) {
                  return const LinearGradient(
                    begin: Alignment.topLeft,
                    end: Alignment.bottomRight,
                    colors: [
                      Color(0xFFFFFFFF),
                      Color(0xFFE3F2FD),
                      Color(0xFF81D4FA),
                    ],
                  ).createShader(bounds);
                },
                child: Icon(
                  Icons.favorite_rounded,
                  size: size * 0.92,
                  color: Colors.white,
                ),
              ),
            ),
          ),
        ],
      ),
    );
  }
}

class _EcgPainter extends CustomPainter {
  const _EcgPainter({
    required this.progress,
    required this.color,
    required this.glow,
  });

  final double progress;
  final Color color;
  final Color glow;

  @override
  void paint(Canvas canvas, Size size) {
    final path = Path();
    final midY = size.height * 0.58;
    final w = size.width;

    path.moveTo(0, midY);
    path.lineTo(w * 0.16, midY);
    path.lineTo(w * 0.22, midY - size.height * 0.1);
    path.lineTo(w * 0.28, midY);
    path.lineTo(w * 0.36, midY);
    path.lineTo(w * 0.42, midY + size.height * 0.14);
    path.lineTo(w * 0.50, midY - size.height * 0.5);
    path.lineTo(w * 0.58, midY + size.height * 0.32);
    path.lineTo(w * 0.64, midY);
    path.lineTo(w * 0.74, midY);
    path.lineTo(w * 0.80, midY - size.height * 0.12);
    path.lineTo(w * 0.86, midY);
    path.lineTo(w, midY);

    final metrics = path.computeMetrics().toList();
    if (metrics.isEmpty) return;
    final metric = metrics.first;
    final visible = metric.extractPath(0, metric.length * progress);

    final glowPaint = Paint()
      ..color = glow.withValues(alpha: 0.4)
      ..style = PaintingStyle.stroke
      ..strokeWidth = 7
      ..strokeCap = StrokeCap.round
      ..strokeJoin = StrokeJoin.round
      ..maskFilter = const MaskFilter.blur(BlurStyle.normal, 10);

    final linePaint = Paint()
      ..color = color
      ..style = PaintingStyle.stroke
      ..strokeWidth = 2.6
      ..strokeCap = StrokeCap.round
      ..strokeJoin = StrokeJoin.round;

    canvas.drawPath(visible, glowPaint);
    canvas.drawPath(visible, linePaint);

    if (progress > 0.02) {
      final tangent = metric.getTangentForOffset(metric.length * progress);
      if (tangent != null) {
        canvas.drawCircle(
          tangent.position,
          4,
          Paint()..color = Colors.white,
        );
      }
    }
  }

  @override
  bool shouldRepaint(covariant _EcgPainter oldDelegate) {
    return oldDelegate.progress != progress ||
        oldDelegate.color != color ||
        oldDelegate.glow != glow;
  }
}
