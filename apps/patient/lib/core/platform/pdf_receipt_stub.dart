import '../../data/models/care_network.dart';
import '../../data/models/models.dart';

const bool kPdfSupported = false;

Future<void> shareRecordPdf(HealthEvent event, {required bool fr}) async {}

Future<void> shareLabBookingPdf(
  LabBooking booking, {
  required String whenFormatted,
  required bool fr,
}) async {}
