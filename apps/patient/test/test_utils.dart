import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';

/// Ends a widget test cleanly once its checks are done.
///
/// Loading a font sends a "system fonts changed" message, and Flutter answers
/// it by scheduling a relayout frame. If the test ends before that frame runs,
/// the binding reports "An animation is still running even after the widget
/// tree was disposed". The relayout can also build list items that start
/// staggered entrance timers.
///
/// So: let in-flight font loads arrive, draw the frame they asked for, take the
/// screen down, then advance the clock so any entrance timer still waiting
/// fires against an unmounted widget and does nothing. Call it last, after the
/// test's expectations.
Future<void> settleFontLoads(WidgetTester tester) async {
  await tester.runAsync(
    () => Future<void>.delayed(const Duration(milliseconds: 50)),
  );
  await tester.pump();
  await tester.pumpWidget(const SizedBox.shrink());
  await tester.pump(const Duration(seconds: 1));
}
