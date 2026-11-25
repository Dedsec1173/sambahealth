import 'dart:math' as math;

import 'package:flutter/material.dart';
import 'package:flutter/physics.dart';

/// Shared spring used across Samba motion (iOS-like fluid feel).
abstract final class SambaSprings {
  static const snappy = SpringDescription(
    mass: 0.85,
    stiffness: 320,
    damping: 22,
  );

  static const soft = SpringDescription(
    mass: 1,
    stiffness: 160,
    damping: 18,
  );

  static const bouncy = SpringDescription(
    mass: 0.7,
    stiffness: 220,
    damping: 14,
  );
}

/// Entrance: blur-clear + rise + slight scale, staggered by [order].
class FadeSlideIn extends StatefulWidget {
  const FadeSlideIn({
    super.key,
    required this.child,
    this.order = 0,
    this.offset = 22,
    this.scaleFrom = 0.96,
  });

  final Widget child;
  final int order;
  final double offset;
  final double scaleFrom;

  @override
  State<FadeSlideIn> createState() => _FadeSlideInState();
}

class _FadeSlideInState extends State<FadeSlideIn>
    with SingleTickerProviderStateMixin {
  late final AnimationController _controller = AnimationController.unbounded(
    vsync: this,
  );
  var _started = false;

  @override
  void initState() {
    super.initState();
    final delay = Duration(milliseconds: 55 * widget.order);
    Future<void>.delayed(delay, _launch);
  }

  void _launch() {
    if (!mounted || _started) return;
    _started = true;
    final simulation = SpringSimulation(SambaSprings.soft, 0, 1, 0);
    _controller.animateWith(simulation);
  }

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return AnimatedBuilder(
      animation: _controller,
      builder: (context, child) {
        final t = _controller.value.clamp(0.0, 1.2);
        final progress = Curves.easeOutCubic.transform(t.clamp(0.0, 1.0));
        final scale =
            widget.scaleFrom + (1 - widget.scaleFrom) * progress;
        return Opacity(
          opacity: progress,
          child: Transform.translate(
            offset: Offset(0, widget.offset * (1 - progress)),
            child: Transform.scale(
              scale: scale,
              alignment: Alignment.topCenter,
              filterQuality: FilterQuality.medium,
              child: child,
            ),
          ),
        );
      },
      child: widget.child,
    );
  }
}

/// Spring press that settles like glass under a finger.
class Pressable extends StatefulWidget {
  const Pressable({
    super.key,
    required this.child,
    this.onTap,
    this.scale = 0.955,
    this.semanticLabel,
  });

  final Widget child;
  final VoidCallback? onTap;
  final double scale;
  final String? semanticLabel;

  @override
  State<Pressable> createState() => _PressableState();
}

class _PressableState extends State<Pressable>
    with SingleTickerProviderStateMixin {
  late final AnimationController _controller = AnimationController.unbounded(
    vsync: this,
  )..value = 1;

  void _to(double target, {double velocity = 0}) {
    if (widget.onTap == null) return;
    _controller.animateWith(
      SpringSimulation(SambaSprings.snappy, _controller.value, target, velocity),
    );
  }

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return Semantics(
      label: widget.semanticLabel,
      button: widget.onTap != null,
      child: GestureDetector(
      behavior: HitTestBehavior.opaque,
      onTap: widget.onTap,
      onTapDown: (_) => _to(widget.scale),
      onTapUp: (_) => _to(1, velocity: 1.2),
      onTapCancel: () => _to(1),
      child: AnimatedBuilder(
        animation: _controller,
        builder: (context, child) {
          return Transform.scale(
            scale: _controller.value,
            filterQuality: FilterQuality.medium,
            child: child,
          );
        },
        child: widget.child,
      ),
    ),
    );
  }
}

/// Counts up with a soft spring overshoot feel.
class AnimatedCount extends StatelessWidget {
  const AnimatedCount({
    super.key,
    required this.value,
    required this.style,
    this.duration = const Duration(milliseconds: 1100),
  });

  final int value;
  final TextStyle style;
  final Duration duration;

  @override
  Widget build(BuildContext context) {
    return TweenAnimationBuilder<double>(
      tween: Tween(begin: 0, end: value.toDouble()),
      duration: duration,
      curve: const _SpringCurve(),
      builder: (context, animated, child) {
        return Text('${animated.round()}', style: style);
      },
    );
  }
}

class _SpringCurve extends Curve {
  const _SpringCurve();

  @override
  double transformInternal(double t) {
    final damped = 1 - math.pow(math.e, -5.2 * t) * math.cos(7.5 * t);
    return damped.clamp(0.0, 1.15);
  }
}

/// Slow drifting motion for decorative background shapes.
class Drift extends StatefulWidget {
  const Drift({
    super.key,
    required this.child,
    this.distance = 14,
    this.seconds = 8,
  });

  final Widget child;
  final double distance;
  final int seconds;

  @override
  State<Drift> createState() => _DriftState();
}

class _DriftState extends State<Drift> with SingleTickerProviderStateMixin {
  late final AnimationController _controller = AnimationController(
    vsync: this,
    duration: Duration(seconds: widget.seconds),
  )..repeat(reverse: true);

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final curve = CurvedAnimation(parent: _controller, curve: Curves.easeInOutSine);
    return AnimatedBuilder(
      animation: curve,
      builder: (context, child) {
        final wave = math.sin(curve.value * math.pi);
        return Transform.translate(
          offset: Offset(wave * 4, -widget.distance * curve.value),
          child: Transform.rotate(
            angle: (curve.value - 0.5) * 0.04,
            child: child,
          ),
        );
      },
      child: widget.child,
    );
  }
}

/// Soft glow pulse for live status / mark rings.
class GlowPulse extends StatefulWidget {
  const GlowPulse({
    super.key,
    required this.child,
    this.min = 0.55,
    this.max = 1,
    this.seconds = 2.4,
  });

  final Widget child;
  final double min;
  final double max;
  final double seconds;

  @override
  State<GlowPulse> createState() => _GlowPulseState();
}

class _GlowPulseState extends State<GlowPulse>
    with SingleTickerProviderStateMixin {
  late final AnimationController _controller = AnimationController(
    vsync: this,
    duration: Duration(milliseconds: (widget.seconds * 1000).round()),
  )..repeat(reverse: true);

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return AnimatedBuilder(
      animation: _controller,
      builder: (context, child) {
        final t = Curves.easeInOutSine.transform(_controller.value);
        final opacity = widget.min + (widget.max - widget.min) * t;
        return Opacity(opacity: opacity, child: child);
      },
      child: widget.child,
    );
  }
}

/// Horizontal slide + fade for tab / page body swaps.
class PageReveal extends StatelessWidget {
  const PageReveal({
    super.key,
    required this.child,
    required this.index,
  });

  final Widget child;
  final int index;

  @override
  Widget build(BuildContext context) {
    return AnimatedSwitcher(
      duration: const Duration(milliseconds: 420),
      switchInCurve: Curves.easeOutCubic,
      switchOutCurve: Curves.easeInCubic,
      transitionBuilder: (child, animation) {
        final slide = Tween<Offset>(
          begin: const Offset(0.04, 0.02),
          end: Offset.zero,
        ).animate(CurvedAnimation(parent: animation, curve: Curves.easeOutCubic));
        return FadeTransition(
          opacity: animation,
          child: SlideTransition(position: slide, child: child),
        );
      },
      child: KeyedSubtree(
        key: ValueKey(index),
        child: child,
      ),
    );
  }
}
