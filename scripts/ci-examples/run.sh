#!/usr/bin/env bash
# Runs one of the examples in ci/ against the test site, with a local runner
# where one exists, and checks that the job fails and saves its reports.
#
#   scripts/ci-examples/run.sh <gitlab|bitbucket|azure|circleci|jenkins>
#
# Needs: Docker, the image built as ghcr.io/trunkcode/check-http-status:latest,
# the test site (scripts/ci-examples/site.js) and SITE_URL set to an address
# containers can reach. Used by .github/workflows/ci-examples.yml.
set -euo pipefail

example=$1
repo=$(cd "$(dirname "$0")/../.." && pwd)
check="node $repo/scripts/ci-examples/check.js"
work=${RUNNER_TEMP:-/tmp}/ci-example-$example
: "${SITE_URL:?Set SITE_URL to the test site}"

# Copy an example with the test site in place of https://www.example.com.
copy() {
  sed "s#https://www.example.com#$SITE_URL#g" "$repo/ci/$1" > "$2"
  grep -q "$SITE_URL" "$2"
}

# The example must fail, because the test site has broken links.
expect_failure() {
  if "$@"; then
    echo "::error::The $example example passed, but the test site has broken links."
    exit 1
  fi
  echo "The $example example failed, as expected. Checking that it failed on the broken links."
}

rm -rf "$work"
mkdir -p "$work"
cd "$work"

case $example in
  gitlab)
    git init -q
    git remote add origin https://gitlab.com/example/website.git
    copy gitlab-ci.yml .gitlab-ci.yml
    git add .gitlab-ci.yml
    git -c user.name=test -c user.email=test@example.com commit -qm test
    # A scheduled pipeline, so the job's rules run it.
    expect_failure gitlab-ci-local --variable CI_PIPELINE_SOURCE=schedule --pull-policy if-not-present check-links
    $check reports/link-report.xml reports/gl-code-quality-report.json reports/link-report.xlsx reports/link-report.html
    ;;

  bitbucket)
    # No local runner exists: run the step's script in its image and user, in a
    # clone folder that belongs to root, as Bitbucket does.
    copy bitbucket-pipelines.yml bitbucket-pipelines.yml
    image=$(yq '.image.name' bitbucket-pipelines.yml)
    user=$(yq '.image.run-as-user' bitbucket-pipelines.yml)
    script=$(yq '.definitions.steps[0].step.script | join("\n")' bitbucket-pipelines.yml)
    clone=/opt/atlassian/pipelines/agent/build
    sudo chown root:root "$work"
    sudo chmod 755 "$work"
    expect_failure docker run --rm --user "$user" -v "$work:$clone" -w "$clone" --entrypoint sh "$image" -ec "$script"
    $check test-results/link-report.xml reports/link-report.xlsx reports/link-report.html
    ;;

  azure)
    # No local runner exists: run the script step with the pipeline's variables
    # and shell, and check the files the publish steps read.
    copy azure-pipelines.yml azure-pipelines.yml
    script=$(yq '.steps[0].script' azure-pipelines.yml)
    results=$(yq '.steps[1].inputs.testResultsFiles' azure-pipelines.yml)
    published=$(yq '.steps[2].publish' azure-pipelines.yml)
    expect_failure env SITE_URL="$(yq '.variables.SITE_URL' azure-pipelines.yml)" bash --noprofile --norc -e -o pipefail -c "$script"
    $check "$results" "$published/link-report.xlsx" "$published/link-report.html"
    ;;

  circleci)
    copy circleci-config.yml config.yml
    circleci version
    circleci config validate config.yml
    # The local runner always pulls the image, so serve this commit's image
    # from a registry on the runner instead of GHCR.
    docker run -d --rm --name ci-examples-registry -p 127.0.0.1:5000:5000 registry:2 > /dev/null
    trap 'docker stop ci-examples-registry > /dev/null 2>&1 || true' EXIT
    docker tag ghcr.io/trunkcode/check-http-status:latest localhost:5000/check-http-status:latest
    for _ in $(seq 1 10); do docker push -q localhost:5000/check-http-status:latest && break; sleep 1; done
    sed -i 's#ghcr.io/trunkcode/check-http-status:latest#localhost:5000/check-http-status:latest#' config.yml
    mkdir -p project
    chmod 777 project
    expect_failure circleci local execute check-links --config config.yml --volume "$work/project:/home/node/project"
    $check project/test-results/link-report.xml project/reports/link-report.xlsx project/reports/link-report.html
    ;;

  jenkins)
    # A throwaway Jenkins with the Docker Pipeline and JUnit plugins runs the
    # Jenkinsfile as a pipeline job.
    : "${JENKINS_WAR:?Set JENKINS_WAR}" "${PLUGIN_MANAGER:?Set PLUGIN_MANAGER}"
    export JENKINS_HOME=$work/home
    mkdir -p "$JENKINS_HOME/init.groovy.d"
    copy Jenkinsfile Jenkinsfile
    java -jar "$PLUGIN_MANAGER" --war "$JENKINS_WAR" --plugin-download-directory "$JENKINS_HOME/plugins" \
      --plugins workflow-aggregator docker-workflow junit > plugins.log 2>&1 || { cat plugins.log; exit 1; }
    cat > "$JENKINS_HOME/init.groovy.d/job.groovy" <<GROOVY
import jenkins.model.Jenkins
import org.jenkinsci.plugins.workflow.cps.CpsFlowDefinition
import org.jenkinsci.plugins.workflow.job.WorkflowJob

def job = Jenkins.get().createProject(WorkflowJob, 'check-links')
job.definition = new CpsFlowDefinition(new File('$work/Jenkinsfile').text, true)
job.scheduleBuild2(0)
GROOVY
    # Jenkins passes its own environment to the container, so keep the test's
    # SITE_URL out of it: the Jenkinsfile sets its own.
    env -u SITE_URL java -Djenkins.install.runSetupWizard=false -jar "$JENKINS_WAR" --httpPort=8081 --httpListenAddress=127.0.0.1 > jenkins.log 2>&1 &
    jenkins=$!
    trap 'kill $jenkins 2>/dev/null || true' EXIT

    build=http://127.0.0.1:8081/job/check-links/1
    result=
    for _ in $(seq 1 120); do
      result=$(curl -fs "$build/api/json" 2>/dev/null | jq -r 'select(.building == false) | .result' || true)
      [ -n "$result" ] && break
      sleep 5
    done
    curl -fs "$build/consoleText" || tail -50 jenkins.log
    if [ "$result" != "FAILURE" ]; then
      echo "::error::The Jenkins build ended with '${result:-no result}', not FAILURE."
      exit 1
    fi
    echo "The jenkins example failed, as expected. Checking that it failed on the broken links."

    failed=$(curl -fs "$build/testReport/api/json" | jq '.failCount')
    if [ "$failed" != "2" ]; then
      echo "::error::Jenkins recorded $failed failed tests, not 2."
      exit 1
    fi
    archive=$JENKINS_HOME/jobs/check-links/builds/1/archive
    $check "$JENKINS_HOME/workspace/check-links/reports/link-report.xml" "$archive/reports/link-report.xlsx" "$archive/reports/link-report.html"
    ;;

  *)
    echo "Unknown example: $example" >&2
    exit 2
    ;;
esac
