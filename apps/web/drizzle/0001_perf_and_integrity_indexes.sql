CREATE INDEX "idx_attendance_records_student_id" ON "attendance_records" USING btree ("student_id");--> statement-breakpoint
CREATE INDEX "idx_attendance_revisions_record_version" ON "attendance_revisions" USING btree ("record_id","version");--> statement-breakpoint
CREATE INDEX "idx_audit_events_inst_created" ON "audit_events" USING btree ("institution_id","created_at");--> statement-breakpoint
CREATE INDEX "idx_audit_events_target_op_created" ON "audit_events" USING btree ("target_id","operation","created_at");--> statement-breakpoint
CREATE INDEX "idx_calendar_exceptions_inst_date" ON "calendar_exceptions" USING btree ("institution_id","class_id","academic_date");--> statement-breakpoint
CREATE INDEX "idx_class_enrollments_student_active" ON "class_enrollments" USING btree ("student_id") WHERE "class_enrollments"."effective_to" IS NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "uq_pending_correction_record_student" ON "correction_requests" USING btree ("record_id","student_id") WHERE "correction_requests"."status" = 'pending';--> statement-breakpoint
CREATE INDEX "idx_correction_requests_student" ON "correction_requests" USING btree ("student_id","created_at");--> statement-breakpoint
CREATE INDEX "idx_correction_requests_pending" ON "correction_requests" USING btree ("status","created_at") WHERE "correction_requests"."status" = 'pending';--> statement-breakpoint
CREATE INDEX "idx_period_instances_teacher_date" ON "period_instances" USING btree ("assigned_teacher_user_id","academic_date");--> statement-breakpoint
CREATE INDEX "idx_role_assignments_user_active" ON "role_assignments" USING btree ("user_id") WHERE "role_assignments"."valid_to" IS NULL;--> statement-breakpoint
CREATE INDEX "idx_role_assignments_inst_role_active" ON "role_assignments" USING btree ("institution_id","role") WHERE "role_assignments"."valid_to" IS NULL;--> statement-breakpoint
CREATE INDEX "idx_roster_snapshot_student_id" ON "roster_snapshot_entries" USING btree ("student_id");--> statement-breakpoint
CREATE INDEX "idx_students_inst_lower_identifier" ON "students" USING btree ("institution_id",lower("student_identifier"));--> statement-breakpoint
CREATE INDEX "idx_subject_assign_class_active" ON "subject_teacher_assignments" USING btree ("class_id","subject_id") WHERE "subject_teacher_assignments"."effective_to" IS NULL;--> statement-breakpoint
CREATE INDEX "idx_timetable_rules_class_id" ON "timetable_rules" USING btree ("class_id","effective_from");--> statement-breakpoint
CREATE INDEX "idx_users_lower_login" ON "users" USING btree (lower("login_identifier"));