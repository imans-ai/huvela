import { addCourse, certificationActionStatus, courseStatus, withdrawCourse } from '../../areas/learning';
import { registerDevelopmentActionKind } from '../../areas/performance/ports';

export function register(): void {
  registerDevelopmentActionKind({ key: 'learning.course', picker: 'learning.course_picker', labelKey: 'huvela.learningPaths.course',
    added: addCourse, withdrawn: withdrawCourse, status: courseStatus });
  registerDevelopmentActionKind({ key: 'learning.certification', picker: 'learning.certification_picker', labelKey: 'huvela.learningPaths.certification',
    status: certificationActionStatus });
}
