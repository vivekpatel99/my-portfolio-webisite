import React, { useEffect } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { Seo, routeSeo } from '@/lib/seo';
import { getCaseStudyBySlug } from '@/data/caseStudies';
import {
  collectionReturnFocusState,
  collectionReturnHref,
  consumeCollectionOriginLocation,
  isGermanArticleOrigin,
} from '@/lib/caseStudyBrowsing';
import CaseStudyArticle from '@/components/CaseStudyArticle';
import NotFound from '@/pages/NotFound';
import '@/components/CaseStudyArticle.css';

const Project = () => {
  const { projectId } = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const project = getCaseStudyBySlug(projectId);

  useEffect(() => {
    const consumed = consumeCollectionOriginLocation(location);
    if (!consumed) return;
    navigate(
      { pathname: location.pathname, search: consumed.search, hash: location.hash },
      { replace: true, state: consumed.state },
    );
  }, [location, navigate]);

  if (!project) return <NotFound />;

  const germanOrigin = isGermanArticleOrigin(location);
  const collectionHref = collectionReturnHref(location);
  const collectionReturnState = project.projectStatus === 'ongoing'
    ? undefined
    : collectionReturnFocusState(location, project.slug);
  const backHref = project.projectStatus === 'ongoing'
    ? '/case-studies/#in-progress'
    : germanOrigin ? '/case-studies/' : collectionHref;

  return (
    <>
      <Seo {...routeSeo[`/project/${project.slug}`]} />
      <CaseStudyArticle
        story={project}
        backHref={backHref}
        backState={germanOrigin ? undefined : collectionReturnState}
        germanCollectionHref={germanOrigin ? collectionHref : undefined}
        germanCollectionState={germanOrigin ? collectionReturnState : undefined}
      />
    </>
  );
};

export default Project;
