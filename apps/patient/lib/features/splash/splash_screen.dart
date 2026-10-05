import 'dart:ui';

import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:google_fonts/google_fonts.dart';

import '../../core/l10n/l10n_ext.dart';
import '../../core/theme/app_colors.dart';

class SplashScreen extends StatefulWidget {
  const SplashScreen({super.key});

  @override
  State<SplashScreen> createState() => _SplashScreenState();
}

class _SplashScreenState extends State<SplashScreen>
    with TickerProviderStateMixin {
  late final AnimationController _intro = AnimationController(
    vsync: this,
    duration: const Duration(milliseconds: 1400),
  );
  late final AnimationController _beat = AnimationController(
    vsync: this,
    duration: const Duration(milliseconds: 1180),
  )..repeat();
  late final AnimationController _ecg = AnimationController(
    vsync: this,
    duration: const Duration(milliseconds: 2360),
  )..repeat();

  @override
  void initState() {
    super.initState();
    _intro.forward();
    Future<void>.delayed(const Duration(milliseconds: 2800), () {
      if (mounted) context.go('/wallet');
    });
  }

  @override
  void dispose() {
    _intro.dispose();
    _beat.dispose();
    _ecg.dispose();
    super.dispose();
  }

  double _lubDub(double t) {
    // Aesthetic clinical lub-dub: sharp first beat, softer second, long rest.
    if (t < 0.12) {
      return Curves.easeOut.transform(t / 0.12);
    }
    if (t < 0.24) {
      return 1 - Curves.easeIn.transform((t - 0.12) / 0.12);
    }
    if (t < 0.34) {
      return 0.55 * Curves.easeOut.transform((t - 0.24) / 0.10);
    }
    if (t < 0.46) {
      return 0.55 * (1 - Curves.easeIn.transform((t - 0.34) / 0.12));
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
      curve: const Interval(0.32, 1, curve: Curves.easeOutCubic),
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
                    center: const Alignment(0, -0.12),
                    radius: 0.85 + pulse * 0.12,
                    colors: [
                      Colors.white.withValues(alpha: 0.16 + pulse * 0.12),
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
                        final scale = (0.92 + reveal.value * 0.08) *
                            (1 + pulse * 0.18);
                        return Transform.scale(
                          scale: scale,
                          child: SizedBox(
                            width: 168,
                            height: 168,
                            child: Stack(
                              alignment: Alignment.center,
                              children: [
                                _HeartbeatHalo(intensity: pulse),
                                _HeartbeatHalo(
                                  intensity: pulse,
                                  size: 132,
                                  delaySoft: true,
                                ),
                                const _HeartbeatHeart(size: 86),
                              ],
                            ),
                          ),
                        );
                      },
                    ),
                    const SizedBox(height: 28),
                    FadeTransition(
                      opacity: copy,
                      child: SlideTransition(
                        position: Tween<Offset>(
                          begin: const Offset(0, 0.16),
                          end: Offset.zero,
                        ).animate(copy),
                        child: Column(
                          children: [
                            Text(
                              context.l10n.appTitle,
                              style: GoogleFonts.fraunces(
                                color: Colors.white,
                                fontSize: 34,
                                fontWeight: FontWeight.w600,
                                letterSpacing: -0.7,
                              ),
                            ),
                            const SizedBox(height: 10),
                            Text(
                              context.l10n.splashLoading,
                              textAlign: TextAlign.center,
                              style: GoogleFonts.manrope(
                                color: Colors.white.withValues(alpha: 0.82),
                                fontWeight: FontWeight.w600,
                                fontSize: 14.5,
                                letterSpacing: 0.2,
                              ),
                            ),
                          ],
                        ),
                      ),
                    ),
                    const SizedBox(height: 36),
                    FadeTransition(
                      opacity: copy,
                      child: SizedBox(
                        width: 220,
                        height: 44,
                        child: AnimatedBuilder(
                          animation: _ecg,
                          builder: (context, child) {
                            return CustomPaint(
                              painter: _EcgPainter(
                                progress: _ecg.value,
                                color: Colors.white.withValues(alpha: 0.92),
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
    final soft = delaySoft ? intensity * 0.65 : intensity;
    return Container(
      width: size,
      height: size,
      decoration: BoxDecoration(
        shape: BoxShape.circle,
        color: Colors.white.withValues(alpha: 0.05 + soft * 0.08),
        border: Border.all(
          color: Colors.white.withValues(alpha: 0.12 + soft * 0.22),
          width: 1.2,
        ),
        boxShadow: [
          BoxShadow(
            color: AppColors.gold.withValues(alpha: 0.18 + soft * 0.28),
            blurRadius: 34 + soft * 24,
            spreadRadius: soft * 4,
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
            color: Colors.white.withValues(alpha: 0.18),
          ),
          ClipRect(
            child: BackdropFilter(
              filter: ImageFilter.blur(sigmaX: 0.4, sigmaY: 0.4),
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
    path.lineTo(w * 0.18, midY);
    path.lineTo(w * 0.24, midY - size.height * 0.08);
    path.lineTo(w * 0.30, midY);
    path.lineTo(w * 0.38, midY);
    path.lineTo(w * 0.44, midY + size.height * 0.12);
    path.lineTo(w * 0.50, midY - size.height * 0.46);
    path.lineTo(w * 0.56, midY + size.height * 0.28);
    path.lineTo(w * 0.62, midY);
    path.lineTo(w * 0.72, midY);
    path.lineTo(w * 0.78, midY - size.height * 0.1);
    path.lineTo(w * 0.84, midY);
    path.lineTo(w, midY);

    final metrics = path.computeMetrics().toList();
    if (metrics.isEmpty) return;
    final metric = metrics.first;
    final visible = metric.extractPath(0, metric.length * progress);

    final glowPaint = Paint()
      ..color = glow.withValues(alpha: 0.35)
      ..style = PaintingStyle.stroke
      ..strokeWidth = 6
      ..strokeCap = StrokeCap.round
      ..strokeJoin = StrokeJoin.round
      ..maskFilter = const MaskFilter.blur(BlurStyle.normal, 8);

    final linePaint = Paint()
      ..color = color
      ..style = PaintingStyle.stroke
      ..strokeWidth = 2.2
      ..strokeCap = StrokeCap.round
      ..strokeJoin = StrokeJoin.round;

    canvas.drawPath(visible, glowPaint);
    canvas.drawPath(visible, linePaint);

    if (progress > 0.02) {
      final tangent = metric.getTangentForOffset(metric.length * progress);
      if (tangent != null) {
        canvas.drawCircle(
          tangent.position,
          3.4,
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
