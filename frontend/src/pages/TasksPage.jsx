import { motion } from 'framer-motion';
import { CheckSquare } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Button, EmptyState, PageHeader } from '../components/ui/primitives.jsx';

export function TasksPage() {
  return (
    <motion.main
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2 }}
      className="mx-auto max-w-7xl space-y-6 px-4 py-6 lg:px-8"
    >
      <PageHeader
        eyebrow="Execution"
        title="Tasks"
        description="Track real-world execution tasks created from approved solutions."
      />

      <EmptyState
        icon={CheckSquare}
        title="No tasks assigned yet"
        description="Execution tasks and milestone tracking are part of the upcoming Solutions & Outcomes phase. No placeholder tasks are shown here."
        action={
          <Button variant="outline" asChild>
            <Link to="/workspaces">Open My Workspaces</Link>
          </Button>
        }
      />
    </motion.main>
  );
}
